const express = require("express");
const bodyParser = require("body-parser");
const pg = require("pg");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const cookieParser = require("cookie-parser");
const multer = require("multer");
const path = require("path");
const nodemailer = require("nodemailer");
const passport = require("passport");
const GoogleStrategy = require("passport-google-oauth20").Strategy;
const session = require("express-session");
const fs = require("fs");
require("dotenv").config();
const app = express();
const port = 3000;

const db = new pg.Client({
  user: process.env.DB_USER,
  host: process.env.DB_HOST,
  database: process.env.DB_NAME,
  password: process.env.DB_PASSWORD,
  port: process.env.DB_PORT
});
db.connect();

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL,
    pass: process.env.EMAIL_PASSWORD
  }
});

app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.static("public"));
app.use(cookieParser());
app.set("view engine", "ejs");
app.use(session({
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false
}));
app.use(passport.initialize());
app.use(passport.session());

passport.serializeUser((user, done) => {
  done(null, user.id);
});

passport.deserializeUser(async (id, done) => {
  try {
    const result = await db.query(`SELECT * FROM users WHERE id = $1`, [id]);
    done(null, result.rows[0]);
  }
  catch (err) {
    done(err, null);
  }
});

passport.use(new GoogleStrategy({
  clientID: process.env.GOOGLE_CLIENT_ID,
  clientSecret: process.env.GOOGLE_CLIENT_SECRET,
  callbackURL: "http://localhost:3000/auth/google/callback"
}, async (accessToken, refreshToken, profile, done) => {
  try {
    const email = profile.emails[0].value;
    let result = await db.query(`SELECT * FROM users WHERE email = $1`, [email]);
    let user;

    if (result.rows.length === 0) {
      result = await db.query(
        `INSERT INTO users(name, email) VALUES($1,$2) RETURNING *`,
        [profile.displayName, email]
      );
      user = result.rows[0];
    }
    else {
      user = result.rows[0];
    }

    done(null, user);
  }
  catch (err) {
    done(err, null);
  }
}));

function authenticate(req, res, next) {
  const token = req.cookies.token;

  if (!token) {
    return res.redirect("/");
  }

  try {
    const user = jwt.verify(token, process.env.JWT_SECRET);
    req.user = user;
    next();
  }
  catch (err) {
    console.log("JWT ERROR:", err);
    res.redirect("/");
  }
}

function adminOnly(req, res, next) {
  if (!req.user.is_admin) {
    return res.send("Access Denied");
  }

  next();
}

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    if (file.fieldname === "thumbnail") {
      cb(null, "uploads/thumbnails");
    }
    else if (file.fieldname === "video") {
      cb(null, "uploads/videos");
    }
    else if (file.fieldname === "profile") {
      cb(null, "uploads/profiles");
    }
  },
  filename: function (req, file, cb) {
    const extension = path.extname(file.originalname);
    cb(null, Date.now() + extension);
  }
});

const upload = multer({ storage: storage });

app.get("/", (req, res) => {
  res.render("page1");
});

app.get("/profile/:filename", (req, res) => {
  res.sendFile(path.join(__dirname, "uploads", "profiles", req.params.filename));
});

app.get("/profile-picture", authenticate, (req, res) => {
  res.render("profile-picture");
});

app.get("/auth/google", passport.authenticate("google", { scope: ["profile", "email"] }));

app.get("/auth/google/callback", passport.authenticate("google", { failureRedirect: "/" }), (req, res) => {
  const token = jwt.sign({
    id: req.user.id,
    name: req.user.name,
    email: req.user.email,
    is_admin: req.user.is_admin
  }, process.env.JWT_SECRET);

  res.cookie("token", token);

  if (req.user.is_admin) {
    return res.redirect("/admin");
  }

  res.redirect("/page2");
});

app.get("/page2", authenticate, async (req, res) => {
  const search = req.query.search || "";

  try {
    if (search.trim() !== "") {
      const channelVideos = await db.query(
        `SELECT videos.*, users.name, users.profile_picture
         FROM videos
         JOIN users ON videos.user_id = users.id
         WHERE LOWER(users.name) LIKE LOWER($1)
         ORDER BY videos.created_at DESC`,
        [`%${search}%`]
      );

      const titleVideos = await db.query(
        `SELECT videos.*, users.name, users.profile_picture
         FROM videos
         JOIN users ON videos.user_id = users.id
         WHERE LOWER(videos.title) LIKE LOWER($1)
         AND videos.id NOT IN (
           SELECT videos.id
           FROM videos
           JOIN users ON videos.user_id = users.id
           WHERE LOWER(users.name) LIKE LOWER($1)
         )
         ORDER BY videos.created_at DESC`,
        [`%${search}%`]
      );

      const videos = [...channelVideos.rows, ...titleVideos.rows];
      return res.render("page2", { videos, search });
    }

    const subscribed = await db.query(
      `SELECT videos.*, users.name, users.profile_picture
       FROM videos
       JOIN users ON videos.user_id = users.id
       WHERE videos.user_id IN (
         SELECT channel_id FROM subscriptions WHERE subscriber_id = $1
       )
       ORDER BY videos.created_at DESC`,
      [req.user.id]
    );

    const remaining = Math.max(0, 12 - subscribed.rows.length);
    let trending = { rows: [] };

    if (remaining > 0) {
      trending = await db.query(
        `SELECT videos.*, users.name, users.profile_picture
         FROM videos
         JOIN users ON videos.user_id = users.id
         WHERE videos.id NOT IN (
           SELECT id FROM videos WHERE user_id IN (
             SELECT channel_id FROM subscriptions WHERE subscriber_id = $1
           )
         )
         ORDER BY views DESC
         LIMIT $2`,
        [req.user.id, remaining]
      );
    }

    const videos = [...subscribed.rows, ...trending.rows];
    res.render("page2", { videos, search });
  }
  catch (err) {
    console.log(err);
    res.send("Error loading videos.");
  }
});

app.get("/upload", authenticate, (req, res) => {
  res.render("upload");
});

app.get("/register", (req, res) => {
  res.render("register", { name: "", email: "", error: "" });
});

app.get("/logout", (req, res) => {
  res.clearCookie("token");
  res.redirect("/");
});

app.post("/register", async (req, res) => {
  const { name, email, password } = req.body;

  try {
    const result = await db.query(
      `SELECT * FROM users WHERE email = $1 OR name = $2`,
      [email, name]
    );

    if (result.rows.length > 0) {
      return res.render("register", { error: "Username or Email already exists.", name, email });
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();

    req.session.pendingUser = { name, email, password };
    req.session.registerOTP = otp;

    await transporter.sendMail({
      to: email,
      subject: "DTube Email Verification",
      html: `
        <h2>DTube Verification</h2>
        <p>Your OTP is:</p>
        <h1>${otp}</h1>
        <p>This OTP is valid until you refresh or close the browser.</p>
      `
    });

    res.redirect("/verify-otp");
  }
  catch (err) {
    console.log(err);
    res.render("register", { error: "Something went wrong.", name, email });
  }
});

app.get("/thumbnail/:filename", (req, res) => {
  res.sendFile(path.join(__dirname, "uploads", "thumbnails", req.params.filename));
});

app.get("/video/:filename", (req, res) => {
  res.sendFile(path.join(__dirname, "uploads", "videos", req.params.filename));
});

app.post("/upload", authenticate, upload.fields([{ name: "thumbnail", maxCount: 1 }, { name: "video", maxCount: 1 }]), async (req, res) => {
  try {
    const title = req.body.title;
    const description = req.body.description;
    const userId = req.user.id;
    const thumbnailPath = req.files.thumbnail[0].path;
    const videoPath = req.files.video[0].path;

    await db.query(
      `INSERT INTO videos(title, description, thumbnail_path, video_path, user_id)
       VALUES($1,$2,$3,$4,$5)`,
      [title, description, thumbnailPath, videoPath, userId]
    );

    res.send(`
      <script>
        alert("Video Uploaded!");
        window.location.href="/page2";
      </script>
    `);
  }
  catch (err) {
    console.log(err);
    res.send("Error uploading.");
  }
});

app.post("/login", async (req, res) => {
  const { email, password } = req.body;

  try {
    const result = await db.query(`SELECT * FROM users WHERE email = $1`, [email]);

    if (result.rows.length === 0) {
      return res.send(`
        <script>
          alert("Username doesn't exist!");
          window.location.href = "/";
        </script>
      `);
    }

    const user = result.rows[0];

    if (!user.password) {
      return res.send(`
        <script>
          alert("This account uses Google Sign-In. Please continue with Google.");
          window.location.href="/";
        </script>
      `);
    }

    const isMatch = await bcrypt.compare(password, user.password);

    if (!isMatch) {
      return res.send(`
        <script>
          alert("Password is incorrect!");
          window.location.href = "/";
        </script>
      `);
    }

    const token = jwt.sign({
      id: user.id,
      name: user.name,
      email: user.email,
      is_admin: user.is_admin
    }, process.env.JWT_SECRET);

    res.cookie("token", token);

    if (user.is_admin) {
      res.redirect("/admin");
    }
    else {
      res.redirect("/page2");
    }
  }
  catch (err) {
    console.log(err);
    res.send(`
      <script>
        alert("Something went wrong!");
        window.location.href = "/";
      </script>
    `);
  }
});

app.get("/watch/:id", authenticate, async (req, res) => {
  const videoId = req.params.id;
  const viewed = req.cookies[`video_${req.params.id}`];

  if (!viewed) {
    await db.query(`UPDATE videos SET views = views + 1 WHERE id = $1`, [req.params.id]);
    res.cookie(`video_${req.params.id}`, "yes", { maxAge: 1000 * 60 * 30 });
  }

  const result = await db.query(
    `SELECT videos.*, users.name, users.subscribers, users.profile_picture
     FROM videos
     JOIN users ON videos.user_id = users.id
     WHERE videos.id = $1`,
    [videoId]
  );

  const suggested = await db.query(
    `SELECT videos.*, users.name
     FROM videos
     JOIN users ON videos.user_id = users.id
     WHERE videos.id != $1
     ORDER BY views DESC`,
    [videoId]
  );

  const comments = await db.query(
    `SELECT comments.*, users.name, users.profile_picture
     FROM comments
     JOIN users ON comments.user_id = users.id
     WHERE video_id = $1
     ORDER BY likes DESC, created_at DESC`,
    [videoId]
  );

  const liked = await db.query(
    `SELECT * FROM video_likes WHERE user_id = $1 AND video_id = $2`,
    [req.user.id, videoId]
  );

  const subscribed = await db.query(
    `SELECT * FROM subscriptions WHERE subscriber_id = $1 AND channel_id = $2`,
    [req.user.id, result.rows[0].user_id]
  );

  res.render("view", {
    video: result.rows[0],
    suggested: suggested.rows,
    liked: liked.rows.length > 0,
    subscribed: subscribed.rows.length > 0,
    comments: comments.rows,
    currentUser: req.user.id
  });
});

app.post("/like/:id", authenticate, async (req, res) => {
  const videoId = req.params.id;
  const userId = req.user.id;

  try {
    const result = await db.query(
      `SELECT * FROM video_likes WHERE user_id = $1 AND video_id = $2`,
      [userId, videoId]
    );

    if (result.rows.length > 0) {
      await db.query(`DELETE FROM video_likes WHERE user_id = $1 AND video_id = $2`, [userId, videoId]);
      await db.query(`UPDATE videos SET likes = likes - 1 WHERE id = $1`, [videoId]);
    }
    else {
      await db.query(`INSERT INTO video_likes(user_id, video_id) VALUES($1,$2)`, [userId, videoId]);
      await db.query(`UPDATE videos SET likes = likes + 1 WHERE id = $1`, [videoId]);
    }

    res.redirect(`/watch/${videoId}`);
  }
  catch (err) {
    console.log(err);
    res.send("Error liking video.");
  }
});

app.get("/admin", authenticate, adminOnly, async (req, res) => {
  const users = await db.query(`SELECT * FROM users ORDER BY subscribers DESC`);
  res.render("admin", { users: users.rows, currentAdmin: req.user });
});

app.post("/subscribe/:id", authenticate, async (req, res) => {
  const channelId = req.params.id;
  const subscriberId = req.user.id;
  const currentVideoId = req.body.videoId;

  try {
    if (subscriberId == channelId) {
      return res.redirect(`/watch/${currentVideoId}`);
    }

    const result = await db.query(
      `SELECT * FROM subscriptions WHERE subscriber_id = $1 AND channel_id = $2`,
      [subscriberId, channelId]
    );

    if (result.rows.length > 0) {
      await db.query(`DELETE FROM subscriptions WHERE subscriber_id = $1 AND channel_id = $2`, [subscriberId, channelId]);
      await db.query(`UPDATE users SET subscribers = subscribers - 1 WHERE id = $1`, [channelId]);
    }
    else {
      await db.query(`INSERT INTO subscriptions(subscriber_id, channel_id) VALUES($1,$2)`, [subscriberId, channelId]);
      await db.query(`UPDATE users SET subscribers = subscribers + 1 WHERE id = $1`, [channelId]);
    }

    res.redirect(`/watch/${currentVideoId}`);
  }
  catch (err) {
    console.log(err);
    res.send("Error subscribing.");
  }
});

app.post("/comment/:id", authenticate, async (req, res) => {
  const videoId = req.params.id;
  const userId = req.user.id;
  const comment = req.body.comment;

  try {
    await db.query(
      `INSERT INTO comments(user_id, video_id, comment) VALUES($1,$2,$3)`,
      [userId, videoId, comment]
    );

    res.redirect(`/watch/${videoId}`);
  }
  catch (err) {
    console.log(err);
    res.send("Error adding comment.");
  }
});

app.get("/channel", authenticate, async (req, res) => {
  try {
    const user = await db.query(`SELECT * FROM users WHERE id = $1`, [req.user.id]);
    const videos = await db.query(`SELECT * FROM videos WHERE user_id = $1 ORDER BY views DESC`, [req.user.id]);

    res.render("channel", { user: user.rows[0], videos: videos.rows });
  }
  catch (err) {
    console.log(err);
    res.send("Error loading channel.");
  }
});

app.get("/edit/:id", authenticate, async (req, res) => {
  const videoId = req.params.id;

  const result = await db.query(
    `SELECT * FROM videos WHERE id = $1 AND user_id = $2`,
    [videoId, req.user.id]
  );

  if (result.rows.length === 0) {
    return res.send("Video not found.");
  }

  res.render("edit", { video: result.rows[0] });
});

app.post("/edit/:id", authenticate, async (req, res) => {
  const videoId = req.params.id;
  const { title, description } = req.body;

  await db.query(
    `UPDATE videos SET title = $1, description = $2 WHERE id = $3 AND user_id = $4`,
    [title, description, videoId, req.user.id]
  );

  res.redirect("/channel");
});

app.post("/delete/:id", authenticate, async (req, res) => {
  try {
    const videoId = req.params.id;

    const result = await db.query(
      `SELECT * FROM videos WHERE id = $1 AND user_id = $2`,
      [videoId, req.user.id]
    );

    if (result.rows.length === 0) {
      return res.send("Video not found.");
    }
    const video = result.rows[0];
    if (video.video_path &&fs.existsSync(video.video_path)) {
      fs.unlinkSync(video.video_path);
    }
    if (video.thumbnail_path &&fs.existsSync(video.thumbnail_path)) {
      fs.unlinkSync(video.thumbnail_path);
    }
    await db.query(`DELETE FROM comments WHERE video_id = $1`, [videoId]);
    await db.query(`DELETE FROM video_views WHERE video_id = $1`, [videoId]);
    await db.query(`DELETE FROM video_likes WHERE video_id = $1`, [videoId]);
    await db.query(`DELETE FROM videos WHERE id = $1`, [videoId]);
    res.redirect("/channel");
  }
  catch (err) {
    console.log(err);
    res.send("Error deleting video.");
  }
});

app.post("/comment/delete/:id", authenticate, async (req, res) => {
  const commentId = req.params.id;
  const videoId = req.body.videoId;

  try {
    const result = await db.query(`SELECT * FROM comments WHERE id = $1`, [commentId]);
    if (result.rows.length === 0) {
      return res.redirect(`/watch/${videoId}`);
    }

    const comment = result.rows[0];
    const video = await db.query(`SELECT * FROM videos WHERE id = $1`, [videoId]);
    const ownerId = video.rows[0].user_id;

    if (req.user.id === comment.user_id || req.user.id === ownerId) {
      await db.query(`DELETE FROM comments WHERE id = $1`, [commentId]);
    }

    res.redirect(`/watch/${videoId}`);
  }
  catch (err) {
    console.log(err);
    res.send("Error deleting comment.");
  }
});

app.post("/admin/delete-user/:id", authenticate, adminOnly, async (req, res) => {
  try {
    const userId = req.params.id;

    const result = await db.query(`SELECT * FROM users WHERE id = $1`, [userId]);

    if (result.rows.length === 0) {
      return res.send("User not found.");
    }

    const user = result.rows[0];
    const videos =await db.query(`SELECT *FROM videosWHERE user_id = $1`,[userId]);
    for (const video of videos.rows) {
      if (video.video_path && fs.existsSync(video.video_path)
      ) {
        fs.unlinkSync(video.video_path);
      }
      if (video.thumbnail_path && fs.existsSync( video.thumbnail_path)
      ) {
        fs.unlinkSync(video.thumbnail_path);
      }
    }
    if (user.profile_picture && fs.existsSync(user.profile_picture)) {
      fs.unlinkSync(user.profile_picture);
    }
    if (user.is_admin) {
      return res.send("Cannot delete another admin.");
    }
    if (Number(userId) === req.user.id) {
      return res.send("You cannot delete yourself.");
    }

    await db.query(`DELETE FROM users WHERE id = $1`, [userId]);
    res.redirect("/admin");
  }
  catch (err) {
    console.log(err);
    res.send("Error deleting user.");
  }
});

app.get("/trending", authenticate, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT videos.*, users.name, users.profile_picture
       FROM videos
       JOIN users ON videos.user_id = users.id
       ORDER BY views DESC`
    );

    res.render("trending", { videos: result.rows });
  }
  catch (err) {
    console.log(err);
    res.send("Error loading trending page.");
  }
});

app.post("/change-profile-picture", authenticate, upload.single("profile"), async (req, res) => {
  try {
    if (!req.file) {
      return res.redirect("/channel");
    }

    const imagePath = req.file.path;

    await db.query(`UPDATE users SET profile_picture = $1 WHERE id = $2`, [imagePath, req.user.id]);
    res.redirect("/channel");
  }
  catch (err) {
    console.log(err);
    res.send("Error uploading profile picture.");
  }
});

app.get("/verify-otp", (req, res) => {
  res.render("verify-otp", { error: null });
});

app.post("/verify-otp", async (req, res) => {
  const { otp } = req.body;

  if (otp !== req.session.registerOTP) {
    return res.render("verify-otp", { error: "Wrong OTP" });
  }

  try {
    const user = req.session.pendingUser;
    const hashedPassword = await bcrypt.hash(user.password, 10);

    await db.query(
      `INSERT INTO users(name, email, password) VALUES($1,$2,$3)`,
      [user.name, user.email, hashedPassword]
    );

    delete req.session.pendingUser;
    delete req.session.registerOTP;

    res.send(`
      <script>
        alert("Registered Successfully!");
        window.location.href="/";
      </script>
    `);
  }
  catch (err) {
    console.log(err);
    res.send("Something went wrong.");
  }
});

app.get("/forgot-password", (req, res) => {
  res.render("forgot-password");
});

app.post("/forgot-password", async (req, res) => {
  const { email } = req.body;

  try {
    const result = await db.query(`SELECT * FROM users WHERE email = $1`, [email]);

    if (result.rows.length === 0) {
      return res.send("No account with this email.");
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();

    req.session.resetOTP = otp;
    req.session.resetEmail = email;

    await transporter.sendMail({
      to: email,
      subject: "DTube Password Reset",
      html: `
        <h2>DTube Password Reset</h2>
        <h1>${otp}</h1>
      `
    });

    res.redirect("/reset-otp");
  }
  catch (err) {
    console.log(err);
    res.send("Something went wrong.");
  }
});

app.get("/reset-otp", (req, res) => {
  res.render("reset-otp", { error: null });
});

app.post("/reset-otp", (req, res) => {
  const { otp } = req.body;

  if (otp !== req.session.resetOTP) {
    return res.render("reset-otp", { error: "Wrong OTP" });
  }

  res.redirect("/new-password");
});

app.get("/new-password", (req, res) => {
  res.render("new-password");
});

app.post("/new-password", async (req, res) => {
  const { password } = req.body;

  try {
    const hash = await bcrypt.hash(password, 10);

    await db.query(`UPDATE users SET password = $1 WHERE email = $2`, [hash, req.session.resetEmail]);

    delete req.session.resetOTP;
    delete req.session.resetEmail;

    res.send(`
      <script>
        alert("Password changed successfully!");
        window.location.href="/";
      </script>
    `);
  }
  catch (err) {
    console.log(err);
    res.send("Something went wrong.");
  }
});

app.post("/comment/like/:id", authenticate, async (req, res) => {
  const commentId = req.params.id;
  const userId = req.user.id;
  const videoId = req.body.videoId;

  const exists = await db.query(
    `SELECT * FROM comment_likes WHERE user_id = $1 AND comment_id = $2`,
    [userId, commentId]
  );

  if (exists.rows.length > 0) {
    await db.query(`DELETE FROM comment_likes WHERE user_id = $1 AND comment_id = $2`, [userId, commentId]);
    await db.query(`UPDATE comments SET likes = likes - 1 WHERE id = $1`, [commentId]);
    return res.redirect("/watch/" + videoId);
  }

  await db.query(`INSERT INTO comment_likes(user_id, comment_id) VALUES($1,$2)`, [userId, commentId]);
  await db.query(`UPDATE comments SET likes = likes + 1 WHERE id = $1`, [commentId]);

  res.redirect("/watch/" + videoId);
});

app.get("/search-suggestions", authenticate, async (req, res) => {
  const q = req.query.q || "";

  if (!q.trim()) {
    return res.json([]);
  }

  const result = await db.query(
    `SELECT title AS text FROM videos WHERE LOWER(title) LIKE LOWER($1)
     UNION
     SELECT name AS text FROM users WHERE LOWER(name) LIKE LOWER($1)
     LIMIT 6`,
    [`%${q}%`]
  );

  res.json(result.rows);
});

app.get("/channel/:id", authenticate, async (req, res) => {
  try {
    const userId = req.params.id;

    const user = await db.query(
      `SELECT id, name, profile_picture, subscribers FROM users WHERE id = $1`,
      [userId]
    );

    const videos = await db.query(
      `SELECT * FROM videos WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId]
    );

    if (user.rows.length === 0) {
      return res.send("Channel not found.");
    }

    res.render("other-channel", { user: user.rows[0], videos: videos.rows });
  }
  catch (err) {
    console.log(err);
    res.send("Error loading channel.");
  }
});

app.post("/delete-account",authenticate,async (req, res) => {
    try {
      const userId =req.user.id;
      const user =
      await db.query( `SELECT *FROM users WHERE id = $1`,[userId]);
      const videos =await db.query(`SELECT *FROM videosWHERE user_id = $1`,[userId]);

      for (const video of videos.rows) {
        if (video.video_path &&fs.existsSync(video.video_path)) {
          fs.unlinkSync( video.video_path);
        }
        if (video.thumbnail_path &&fs.existsSync(video.thumbnail_path)) {
          fs.unlinkSync(video.thumbnail_path);
        }
      }
      if (user.rows[0].profile_picture && fs.existsSync(user.rows[0].profile_picture)) {
        fs.unlinkSync(user.rows[0].profile_picture);
      }
      await db.query(`DELETE FROM users WHERE id = $1`,[userId]);
      res.clearCookie("token");
      req.session.destroy(
        () => {
          res.redirect("/");
        }
      );
    } catch (err) {
      console.log(err);
      res.send("Error deleting account.");
    }
  }
);

app.get("/admin/user/:id", authenticate, adminOnly, async (req, res) => {
  const userId = req.params.id;

  try {
    const user = await db.query(`SELECT * FROM users WHERE id = $1`, [userId]);
    const videos = await db.query(`SELECT * FROM videos WHERE user_id = $1`, [userId]);

    if (user.rows.length === 0) {
      return res.send("User not found.");
    }

    res.render("admin-user", { user: user.rows[0], videos: videos.rows });
  }
  catch (err) {
    console.log(err);
    res.send("Error loading user.");
  }
});

app.post("/admin/delete-video/:id", authenticate, adminOnly, async (req, res) => {
  try {
    const videoId = req.params.id;

    const result = await db.query(`SELECT * FROM videos WHERE id = $1`, [videoId]);

    if (result.rows.length === 0) {
      return res.send("Video not found.");
    }

    const video = result.rows[0];
    if (video.video_path &&fs.existsSync(video.video_path)) {
      fs.unlinkSync(video.video_path);
    }
    if (video.thumbnail_path &&fs.existsSync(video.thumbnail_path)) {
      fs.unlinkSync(video.thumbnail_path);
    }
    await db.query(`DELETE FROM comments WHERE video_id = $1`, [videoId]);
    await db.query(`DELETE FROM video_views WHERE video_id = $1`, [videoId]);
    await db.query(`DELETE FROM video_likes WHERE video_id = $1`, [videoId]);
    await db.query(`DELETE FROM videos WHERE id = $1`, [videoId]);
    res.redirect(`/admin/user/${video.user_id}`);
  }
  catch (err) {
    console.log(err);
    res.send("Error deleting video.");
  }
});

app.listen(port, () => {
  console.log(`Server running on port ${port}`);
});