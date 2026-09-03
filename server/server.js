import "dotenv/config";


import express from 'express';

import http from 'http';
import cors from 'cors';
import { connectDB } from './lib/db.js';
import userRoutes from './routes/userRoutes.js';
import messageRoutes from './routes/messagesRoutes.js';
import { Server } from "socket.io" ;

const app = express();
const server = http.createServer(app);

console.log(process.env.REDIS_URL);

//initialise socket.io
export const io = new Server(server, {
    cors: {
        origin: "*",
        
    },
});

export const userSocketMap = {};

//socket.io connection handler
io.on("connection", (socket) => {
    const userId = socket.handshake.query.userId;
    console.log(`User connected: ${userId}`);

    if(userId) {
        userSocketMap[userId] = socket.id;
    }

    const onlineUserIds = Object.keys(userSocketMap);
    io.emit("getOnlineUsers", onlineUserIds);

    socket.on("disconnect", () => {
        console.log(`User disconnected: ${userId}`);
        if(userId) delete userSocketMap[userId];
        io.emit("getOnlineUsers", Object.keys(userSocketMap));
    });
});

//middleware
app.use(express.json({limit: '4mb'}));
app.use(cors());

//routes setup
app.use('/api/status', (req, res) => {res.send('Server is running')});
app.use('/api/auth', userRoutes);
app.use("/api/messages" ,messageRoutes);

//connect to database


await connectDB();

const PORT = process.env.PORT || 4999;

if (!process.env.VERCEL) {
    server.listen(PORT, () => {
        console.log("Server is running on port " + PORT);
    });
}

export default app;
export { app, server };
