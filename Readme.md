# Chat App

A full-stack real-time chat application built with React, designed to provide a simple and responsive interface for one-to-one communication.

## Features

* User registration and login
* JWT-based authentication
* Persistent authentication using local storage
* Real-time messaging using Socket.IO
* Online/offline user status
* User search functionality
* Unseen message counters
* Text messaging
* Image messaging
* User profile management
* Profile picture and bio updates
* Media gallery for shared images
* Responsive chat interface
* Toast notifications for user feedback
* Protected application routes

## Tech Stack

### Frontend

* React 19
* Vite
* React Router
* Tailwind CSS
* Axios
* Socket.IO Client
* React Hot Toast

### Backend

* Node.js
* Express.js
* Socket.IO
* REST APIs
* JWT Authentication
* MongoDB

### Other

* Git & GitHub
* Vercel — Frontend Deployment
* Render — Backend Deployment
* MongoDB Atlas — Database

## Application Flow

```text
                    ┌──────────────────┐
                    │      Client      │
                    │   React + Vite   │
                    └────────┬─────────┘
                             │
                    REST API │ Socket.IO
                             │
                             ▼
                    ┌──────────────────┐
                    │     Backend      │
                    │ Node + Express   │
                    │    Socket.IO     │
                    └────────┬─────────┘
                             │
                             ▼
                    ┌──────────────────┐
                    │     MongoDB      │
                    │   Data Storage   │
                    └──────────────────┘
```

The frontend communicates with the backend through REST APIs for authentication, users, profiles and message operations. Socket.IO is used to establish real-time communication and update online users and incoming messages.

## Key Implementation Details

### Authentication

The application supports both signup and login flows. After successful authentication, the JWT token is stored on the client and used for authenticated API requests.

Authentication state is managed globally through React Context.

### Real-Time Communication

Socket.IO Client is used to establish a persistent connection with the backend.

The application tracks connected users and updates their online/offline status in real time.

Incoming messages are handled through Socket.IO events and reflected immediately in the chat interface.

### Messaging

Users can:

* Send text messages
* Send images
* View message timestamps
* View unread message counts
* Automatically scroll to the latest message

Messages are retrieved from the backend when a conversation is selected and new messages are appended to the current conversation in real time.

### User Management

The sidebar provides:

* User search
* Online/offline indicators
* Unseen message counts
* Conversation selection

Users can also update their profile information, including their name, bio and profile picture.

### Media

Users can send image messages directly from the chat interface.

Images shared in a conversation are also collected in the conversation's media section, where they can be viewed separately.

## Project Structure

```text
chat-app/
│
├── public/
│
├── src/
│   ├── assets/
│   │
│   ├── components/
│   │   ├── ChatContainer.jsx
│   │   ├── RightSidebar.jsx
│   │   └── Sidebar.jsx
│   │
│   ├── context/
│   │   ├── Authcontext.jsx
│   │   └── ChatContext.jsx
│   │
│   ├── pages/
│   │   ├── HomePage.jsx
│   │   ├── LoginPage.jsx
│   │   └── ProfilePage.jsx
│   │
│   ├── App.jsx
│   ├── index.css
│   └── main.jsx
│
├── .gitignore
├── package.json
├── vite.config.js
└── README.md
```

## Installation

### 1. Clone the repository

```bash
git clone https://github.com/ervikrammishra-work/project1.git
```

### 2. Navigate to the frontend

```bash
cd project1/chat-app
```

### 3. Install dependencies

```bash
npm install
```

### 4. Configure environment variables

Create a `.env` file in the `chat-app` directory:

```env
VITE_BACKEND_URL=http://localhost:5000
```

Replace the URL with your deployed backend URL when running the production frontend.

### 5. Start the development server

```bash
npm run dev
```

The application will be available at the local URL provided by Vite.

## Production Build

To create a production build:

```bash
npm run build
```

To preview the production build locally:

```bash
npm run preview
```

## Environment Variables

| Variable           | Description                                 |
| ------------------ | ------------------------------------------- |
| `VITE_BACKEND_URL` | URL of the backend API and Socket.IO server |

Do not commit `.env` files or other credentials/secrets to GitHub.

## Deployment

The frontend can be deployed as a Vite application on platforms such as Vercel.

For production deployment, configure:

```env
VITE_BACKEND_URL=https://your-backend-url
```

The backend must also allow requests from the deployed frontend origin through its CORS configuration.

## Future Improvements

* Typing indicators
* Message delivery/read receipts
* Message deletion and editing
* Group conversations
* Better image/file storage
* Message pagination
* Push notifications
* Improved validation and error handling
* End-to-end encryption

## Author

**Vikram Mishra**

GitHub:
https://github.com/ervikrammishra-work

## License

This project is intended for educational and portfolio purposes.
