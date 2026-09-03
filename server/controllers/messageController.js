import User from "../models/User.js";
import notificationQueue from "../queues/notificationqueues.js";
import Message from "../models/Message.js";
import { io, userSocketMap } from "../server.js";
import cloudinary from "../lib/cloudinary.js";
import redisClient from "../lib/redis.js";


//get all users except the loogged in user
export const getUsersForSidebar = async (req, res) => {
    try {
        const userId = req.user._id;
        const filteredUsers = await User.find({ _id: { $ne: userId } }).select("-password"); //$ne means not equal to

        //count. number of unread messages for each user
        const unseenMessages = {}
        const promises = filteredUsers.map(async (user) => {
            const messages = await Message.find({ sender: user._id, receiver: userId, seen: false });
           if(messages.length > 0) unseenMessages[user._id] = messages.length;
        })
        await Promise.all(promises);
        res.json({ success: true, users: filteredUsers, unseenMessages });
    }catch(error){
        console.log(error.message);
        res.status(500).json({success: false, message: "Error fetching users", error: error.message});

    }
}

//get all messages for selected users 
//get all messages for selected users 
export const getMessages = async (req, res) => {
    try {
        const { id: selectedUserId } = req.params;

        const myId = req.user._id.toString();
        const otherUserId = selectedUserId.toString();

        // Create a unique Redis key for this conversation
        const cacheKey = `messages:${myId}:${otherUserId}`;

        // 1. Check Redis
        const cachedMessages = await redisClient.get(cacheKey);

        if (cachedMessages) {
            console.log("CACHE HIT");

            // Mark unread messages as seen
            await Message.updateMany(
                {
                    senderId: otherUserId,
                    receiverId: myId,
                    seen: false
                },
                {
                    $set: { seen: true }
                }
            );

            return res.json({
                success: true,
                messages: JSON.parse(cachedMessages)
            });
        }

        console.log("CACHE MISS");

        // 2. Redis doesn't have the data  get from MongoDB
        const messages = await Message.find({
            $or: [
                {
                    senderId: myId,
                    receiverId: otherUserId
                },
                {
                    senderId: otherUserId,
                    receiverId: myId
                }
            ]
        });

        // 3. Store the messages in Redis
        // EX: 300 means cache expires after 5 minutes
        await redisClient.set(
            cacheKey,
            JSON.stringify(messages),
            {
                EX: 300
            }
        );

        // 4. Mark unread messages as seen
        await Message.updateMany(
            {
                senderId: otherUserId,
                receiverId: myId,
                seen: false
            },
            {
                $set: { seen: true }
            }
        );

        // 5. Send response
        res.json({
            success: true,
            messages
        });

    } catch (error) {
        console.log(error.message);

        res.status(500).json({
            success: false,
            message: "Error fetching messages",
            error: error.message
        });
    }
};

//api to mark msg as seen using message id 
export const markMessageAsSeen = async (req, res) => {
    try{
        const {id } = req.params;
        await Message.findByIdAndUpdate(id, {seen: true});
        res.json({success: true, message: "Message marked as seen"});


    }catch(error){
        console.log(error.message);
        res.status(500).json({success: false, message: "Error marking message as seen", error: error.message});
    }
}

//send message to selected user
export const sendMessage = async (req, res) => {
    try{
        const {text,image} = req.body;
        const receiverId = req.params.id;
        const senderId = req.user._id;

        let imageUrl = null;
        if(image){
            const uploadedImage = await cloudinary.uploader.upload(image);
            imageUrl = uploadedImage.secure_url;
        }

        const newMessage = await Message.create({
            senderId,
            receiverId,
            text,
            image: imageUrl,
        });
        await redisClient.del(
                `messages:${senderId.toString()}:${receiverId.toString()}`
            );

        await redisClient.del(
                `messages:${receiverId.toString()}:${senderId.toString()}`
);

            //emit message to receiver if online
            const receiverSocketId = userSocketMap[receiverId];
            if(receiverSocketId){
                io.to(receiverSocketId).emit("newMessage", newMessage);
            }else{
                 // Receiver is offline → create background notification job
                await notificationQueue.add(
                    "new-message",
                {
                     senderId,
                    receiverId,
                    messageId: newMessage._id.toString(),
                    text
                },
                {
                    attempts: 3,
                    backoff: {
                    type: "exponential",
                    delay: 1000
                }
            }
            );
                console.log("Offline notification job added");
            } 
            res.json({success: true, message: "Message sent successfully", newMessage});
            
        }
    
    catch(error){
        console.log(error.message);
        res.status(500).json({success: false, message: "Error sending message", error: error.message});
    }
}