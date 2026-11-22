import { createHash } from "node:crypto";
import User from "../models/User.js";
import notificationQueue from "../queues/notificationqueues.js";
import Message from "../models/Message.js";
import { io } from "../server.js";
import cloudinary from "../lib/cloudinary.js";
import { isUserOnline } from "../lib/userPresence.js";
import { getSharedPresence } from "../lib/presenceRedis.js";
import {
    cacheConversation,
    conversationCacheKeys,
    getCachedConversation,
    invalidateConversationCache,
} from "../lib/messageCache.js";
import { userSocketRoomName } from "../lib/sessionRealtime.js";


//get all users except the loogged in user
export const getUsersForSidebar = async (req, res) => {
    try {
        const userId = req.user._id;
        const filteredUsers = await User.find({ _id: { $ne: userId } }).select("-password"); //$ne means not equal to

        //count. number of unread messages for each user
        const unseenMessages = {}
        const promises = filteredUsers.map(async (user) => {
            const messages = await Message.find({ senderId: user._id, receiverId: userId, seen: false });
           if(messages.length > 0) unseenMessages[user._id] = messages.length;
        })
        await Promise.all(promises);
        res.json({ success: true, users: filteredUsers, unseenMessages });
    }catch(error){
        console.error("Direct-message sidebar lookup failed");
        res.status(500).json({success: false, message: "Error fetching users"});

    }
}

//get all messages for selected users 
//get all messages for selected users 
export const getMessages = async (req, res) => {
    try {
        const { id: selectedUserId } = req.params;

        const myId = req.user._id.toString();
        const otherUserId = selectedUserId.toString();
        const [cacheKey] = conversationCacheKeys(myId, otherUserId);

        const receiptUpdate = await Message.updateMany(
            {
                senderId: otherUserId,
                receiverId: myId,
                seen: false,
            },
            { $set: { seen: true } },
        );
        const receiptsChanged = Number(
            receiptUpdate?.modifiedCount ?? receiptUpdate?.nModified ?? 0,
        ) > 0;
        const cacheInvalidated = receiptsChanged
            ? await invalidateConversationCache(myId, otherUserId)
            : true;
        if (cacheInvalidated) {
            const cachedMessages = await getCachedConversation(cacheKey);
            if (cachedMessages) {
                try {
                    return res.json({ success: true, messages: JSON.parse(cachedMessages) });
                } catch {
                    console.error("Direct-message cache contained invalid data");
                }
            }
        }

        const messages = await Message.find({
            $or: [
                { senderId: myId, receiverId: otherUserId },
                { senderId: otherUserId, receiverId: myId },
            ],
        });
        await cacheConversation(cacheKey, messages);
        return res.json({ success: true, messages });

    } catch (error) {
        console.error("Direct-message history lookup failed");
        return res.status(500).json({ success: false, message: "Error fetching messages" });
    }
};

//api to mark msg as seen using message id 
export const markMessageAsSeen = async (req, res) => {
    try{
        const { id } = req.params;
        const message = await Message.findOneAndUpdate(
            { _id: id, receiverId: req.user._id },
            { $set: { seen: true } },
            { new: true },
        );
        if (!message) {
            return res.status(404).json({ success: false, message: "Message not found" });
        }
        await invalidateConversationCache(message.senderId, message.receiverId);
        return res.json({success: true, message: "Message marked as seen"});
    }catch(error){
        console.error("Direct-message read receipt update failed");
        return res.status(500).json({success: false, message: "Error marking message as seen"});
    }
}

//send message to selected user
export const sendMessage = async (req, res) => {
    try{
        const { text, image, clientMessageId } = req.body;
        const receiverId = req.params.id;
        const senderId = req.user._id.toString();
        const filter = { senderId, receiverId, clientMessageId };
        const payloadHash = createHash("sha256")
            .update(JSON.stringify({ text: text ?? "", image: image ?? "" }))
            .digest("hex");

        const existing = await Message.findOne(filter);
        if (existing) {
            if (existing.payloadHash !== payloadHash) {
                return res.status(409).json({
                    success: false,
                    message: "clientMessageId was already used for different content",
                });
            }
            return res.json({
                success: true,
                message: "Message sent successfully",
                newMessage: existing,
                duplicate: true,
            });
        }

        let imageUrl = null;
        if(image){
            const uploadedImage = await cloudinary.uploader.upload(image);
            imageUrl = uploadedImage.secure_url;
        }

        let newMessage;
        try {
            newMessage = await Message.create({
                ...filter,
                payloadHash,
                text: text ?? "",
                image: imageUrl,
            });
        } catch (error) {
            if (error?.code !== 11000) throw error;
            const duplicate = await Message.findOne(filter);
            if (!duplicate) throw error;
            if (duplicate.payloadHash !== payloadHash) {
                return res.status(409).json({
                    success: false,
                    message: "clientMessageId was already used for different content",
                });
            }
            return res.json({
                success: true,
                message: "Message sent successfully",
                newMessage: duplicate,
                duplicate: true,
            });
        }

        await invalidateConversationCache(senderId, receiverId);
        try {
            io.to(userSocketRoomName(receiverId)).emit("newMessage", newMessage);
        } catch {
            console.error("Direct-message realtime delivery failed");
        }
        let receiverOffline = false;
        const sharedPresence = getSharedPresence();
        if (sharedPresence) {
            try {
                const presence = await sharedPresence.getPresence(receiverId);
                receiverOffline = presence.state === "OFFLINE";
            } catch {
                console.error("Direct-message presence lookup failed");
                receiverOffline = false;
            }
        } else {
            receiverOffline = !isUserOnline(receiverId);
        }
        if (receiverOffline) {
            try {
                await notificationQueue.add(
                    "new-message",
                    { senderId, receiverId, messageId: newMessage._id.toString(), text },
                    {
                        attempts: 3,
                        backoff: { type: "exponential", delay: 1000 },
                    },
                );
            } catch {
                console.error("Offline message notification enqueue failed");
            }
        }
        return res.json({
            success: true,
            message: "Message sent successfully",
            newMessage,
            duplicate: false,
        });
    } catch (error) {
        console.error("Direct-message send failed");
        return res.status(500).json({ success: false, message: "Error sending message" });
    }
};