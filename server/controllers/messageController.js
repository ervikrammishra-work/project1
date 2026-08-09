import User from "../models/User.js";
import Message from "../models/Message.js";
import { io, userSocketMap } from "../server.js";
import cloudinary from "../lib/cloudinary.js";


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
export const getMessages = async (req, res) => {
    try{
    const {id : selectedUserId} = req.params;
    const myId = req.user._id;

    const messages = await Message.find({
        $or: [
            { senderId: myId, receiverId: selectedUserId },
            { senderId: selectedUserId, receiverId: myId }
        ]

    })
    await Message.updateMany({ senderId: selectedUserId, receiverId: myId, seen: false }, { $set: { seen: true } });
    res.json({success: true, messages});
    }catch(error){
        console.log(error.message);
        res.status(500).json({success: false, message: "Error fetching messages", error: error.message});
    }
}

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

            //emit message to receiver if online
            const receiverSocketId = userSocketMap[receiverId];
            if(receiverSocketId){
                io.to(receiverSocketId).emit("newMessage", newMessage);
            }
            res.json({success: true, message: "Message sent successfully", newMessage});
            
        }
    
    catch(error){
        console.log(error.message);
        res.status(500).json({success: false, message: "Error sending message", error: error.message});
    }
}