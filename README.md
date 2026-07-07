 DTube – A FullStack Video Sharing Platform

DTube is a fullstack video sharing platform inspired by YouTube that allows users to upload, watch, and interact with videos. 
The main objective of this project was to understand how modern web applications work by integrating authentication, databases, file uploads,
search functionality, and an administrative dashboard into a single platform.

The platform enables users to:

Create an account and log in securely.
Sign in using Google OAuth.
Upload videos along with thumbnails.
Like videos and comments.
Subscribe to channels.
Search for videos and channels.
Manage their own channel.
Interact with other users through comments.
Allow administrators to manage users and content.


Frontend
HTML 
CSS 
EJS  

The frontend provides:
Login and registration pages
Home page with videos
Watch page
Upload page
Channel pages
Admin dashboard
Search suggestions
Interactive buttons and forms

Backend

Node.js 
Express.js 

The backend handles:
Authentication
Business logic
Database operations
File uploads
Routing
Authorization
Email services
Database

The application uses PostgreSQL as its  database.

The database stores:
User information
Video information
Comments
Likes
Subscriptions
Administrative information
Authentication Technologies

The project uses two authentication mechanisms:

JWT (JSON Web Tokens)
JWT is used to keep users logged in securely. After successful login, a token is generated and stored in cookies. Every protected route verifies this token before allowing access.

Google OAuth 2.0
Users can also log in using their Google accounts. If a user signs in with Google for the first time, a new account is automatically created.


Email Services

The project uses:
Nodemailer
Gmail SMTP

Email services are used for:
OTP verification during registration.
Password reset functionality.
File Uploads

The application uses:
Multer
Multer handles:
Video uploads
Thumbnail uploads
Profile picture uploads

All uploaded files are stored locally on the server.

 System Architecture

The application follows a layered architecture.

Browser (Client)
        │
        ▼
Frontend (EJS + HTML + CSS + JavaScript)
        │
        ▼
Express Server (Node.js)
        │
        ├── Authentication Layer
        │      ├── JWT
        │      └── Google OAuth
        │
        ├── Business Logic Layer
        │      ├── Videos
        │      ├── Comments
        │      ├── Likes
        │      ├── Subscriptions
        │      └── Search
        │
        ├── Database Layer
        │      └── PostgreSQL
        │
        └── File Storage Layer
               ├── Videos
               ├── Thumbnails
               └── Profile Pictures

Database Design

Users Table
This table stores information about every registered user.
It stores:
User name
Email address
Password
Profile picture
Subscriber count
Administrator status

Each user can:
Upload multiple videos.
Write multiple comments.
Subscribe to multiple channels.
Receive subscriptions from other users.

Videos Table
This table stores all uploaded videos.
It stores:
Video title
Description
Thumbnail path
Video file path
Number of views
Number of likes
Owner of the video
Upload time
Each video belongs to one user.

A single video can have:
Many comments
Many likes

Comments Table
This table stores all comments posted on videos.
It stores:
Comment text
Author of the comment
Video on which the comment was posted
Number of likes
Time of creation

Subscriptions Table
This table keeps track of channel subscriptions.
It stores:
The subscriber
The channel being subscribed to
This creates a many-to-many relationship between users.

Video Likes Table
This table records which user liked which video.
Its purpose is to:
Prevent duplicate likes.
Allow users to unlike videos.

Comment Likes Table
This table stores likes on comments.
It is used to:
Prevent multiple likes from the same user.
Sort comments based on popularity.
Authentication Flow

Registration Process

User enters details
        ↓
Check if user already exists
        ↓
Generate OTP
        ↓
Send OTP through email
        ↓
User enters OTP
        ↓
Password is encrypted
        ↓
Account is created

Login Process
User enters email and password
        ↓
Database verifies credentials
        ↓
Generate JWT Token
        ↓
Store token inside cookies
        ↓
Redirect to application

Google Login Process
User clicks Google Sign In
        ↓
Google authenticates user
        ↓
Application receives user information
        ↓
Create account if necessary
        ↓
Generate JWT
        ↓
Redirect to application

Video Upload Logic
User selects thumbnail and video
        ↓
Multer stores files on server
        ↓
Video information saved in database
        ↓
Video becomes visible to users

Like System
When a user clicks like:
The system checks whether the user has already liked the video.
If yes, the like is removed.
If not, the like is added.
The same logic is used for comment likes.

Subscription System
When a user subscribes:
A record is inserted into the subscriptions table.
Subscriber count is increased.
When unsubscribing:
The record is removed.
Subscriber count is decreased.

Comment System
Users can:
Post comments.
Delete their own comments.
Like comments.
Video owners can also remove comments under their videos.

Comments are sorted according to:
Number of likes.
Most recent comments.

Search System
The search feature supports:
Channel Search
Searches channels by name.
Video Search
Searches videos by title.
Search Suggestions

Trending System
Trending videos are currently calculated using:
Videos with highest views
and displayed in descending order.

 Channel System
Every user has a personal channel page that displays:
Profile picture
Subscriber count
Uploaded videos
Video statistics

Users can:
Edit their videos.
Delete videos.
Change profile pictures.

 Admin Dashboard
Administrators have additional privileges.
The admin can:
View all registered users.
Visit any user's channel.
Delete inappropriate videos.
Delete entire user accounts.
This enables moderation of the platform.

File Management

The application stores:

Videos
Thumbnails
Profile pictures
inside local folders.
Whenever:
A video is deleted, or
An account is deleted,
all associated files are automatically removed from storage.

WebSocket / Live Chat

The current version of DTube does not implement live chat or WebSockets.

Future versions may include:

Socket.IO integration
Real-time comments
Real-time notifications
Live streaming chat
Future Enhancements

Possible improvements include:
Infinite scrolling
Video recommendations
Notifications
Cloud storage using AWS S3
Video streaming using chunked delivery
Live chat
Mobile responsive redesign
Real-time analytics dashboard


Local Setup Instructions

Clone Repository

git clone <repository-url>
cd DTube


Install Dependencies
npm install


Create .env file
PORT=3000
DB_USER=
DB_HOST=
DB_NAME=
DB_PASSWORD=
DB_PORT=
JWT_SECRET=
SESSION_SECRET=
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
EMAIL=
EMAIL_PASSWORD=

Start PostgreSQL
Create the required database and tables.

Run the application

THANK YOU by SUSEENTHER S 
