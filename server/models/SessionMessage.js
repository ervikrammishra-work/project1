import mongoose from "mongoose";

const sessionMessageSchema = new mongoose.Schema({
    sessionId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Session",
        required: true,
        immutable: true,
    },
    senderId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        immutable: true,
    },
    body: {
        type: String,
        required: true,
        trim: true,
        minlength: 1,
        maxlength: 4000,
        immutable: true,
    },
    clientMessageId: {
        type: String,
        required: true,
        minlength: 8,
        maxlength: 128,
        immutable: true,
    },
}, { timestamps: true });

sessionMessageSchema.index(
    { sessionId: 1, senderId: 1, clientMessageId: 1 },
    { unique: true },
);
sessionMessageSchema.index({ sessionId: 1, createdAt: -1, _id: -1 });

const SessionMessage = mongoose.model("SessionMessage", sessionMessageSchema);
export default SessionMessage;
