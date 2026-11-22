import mongoose from "mongoose";

const messageSchema = new mongoose.Schema({
    senderId:{
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    },
    receiverId:{
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    },
    clientMessageId: {
        type: String,
        required: true,
        minlength: 8,
        maxlength: 128,
        immutable: true,
    },
    payloadHash: {
        type: String,
        required: true,
        immutable: true,
    },
    text:{
        type: String ,
    },
    image:{
        type: String,
    },
    seen:{
        type: Boolean,
        default: false
    }

},{timestamps: true});

messageSchema.index(
    { senderId: 1, receiverId: 1, clientMessageId: 1 },
    {
        unique: true,
        partialFilterExpression: { clientMessageId: { $type: "string" } },
    },
);
messageSchema.index({ senderId: 1, receiverId: 1, createdAt: -1 });
messageSchema.index({ receiverId: 1, senderId: 1, createdAt: -1 });
messageSchema.index({ senderId: 1, receiverId: 1, seen: 1 });

const Message = mongoose.model("Message", messageSchema);
export default Message;