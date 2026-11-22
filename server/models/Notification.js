import mongoose from "mongoose";

const notificationSchema = new mongoose.Schema({
    recipient: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        immutable: true,
    },
    type: {
        type: String,
        enum: ["SESSION_INVITATION"],
        required: true,
    },
    title: {
        type: String,
        required: true,
        maxlength: 160,
    },
    message: {
        type: String,
        required: true,
        maxlength: 1000,
    },
    sessionId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Session",
        required: true,
        immutable: true,
    },
    invitationId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "SessionInvitation",
        required: true,
        immutable: true,
    },
    invitationStatus: {
        type: String,
        enum: ["PENDING", "ACCEPTED", "DECLINED", "REVOKED", "EXPIRED"],
        default: "PENDING",
        required: true,
    },
    readAt: {
        type: Date,
        default: null,
    },
    idempotencyKey: {
        type: String,
        required: true,
        immutable: true,
    },
}, { timestamps: true });

notificationSchema.index({ recipient: 1, createdAt: -1 });
notificationSchema.index({ recipient: 1, readAt: 1 });
notificationSchema.index({ recipient: 1, idempotencyKey: 1 }, { unique: true });
notificationSchema.index({ recipient: 1, invitationId: 1 }, { unique: true });

const Notification = mongoose.model("Notification", notificationSchema);
export default Notification;
