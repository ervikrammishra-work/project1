import mongoose from "mongoose";

const sessionInvitationSchema = new mongoose.Schema({
    sessionId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Session",
        required: true,
        immutable: true,
    },
    inviterId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        immutable: true,
    },
    inviteeUserId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null,
    },
    inviteeEmail: {
        type: String,
        lowercase: true,
        trim: true,
        default: null,
    },
    tokenHash: {
        type: String,
        required: true,
        unique: true,
        select: false,
    },
    status: {
        type: String,
        enum: ["PENDING", "ACCEPTED", "DECLINED", "REVOKED", "EXPIRED"],
        default: "PENDING",
        required: true,
    },
    expiresAt: {
        type: Date,
        required: true,
    },
    acceptedAt: {
        type: Date,
        default: null,
    },
    revokedAt: {
        type: Date,
        default: null,
    },
}, { timestamps: true });

sessionInvitationSchema.index({ sessionId: 1, status: 1, expiresAt: 1 });
sessionInvitationSchema.index({ inviteeUserId: 1, status: 1, expiresAt: 1 });
sessionInvitationSchema.index({ inviteeEmail: 1, status: 1, expiresAt: 1 });
sessionInvitationSchema.index(
    { sessionId: 1, inviteeUserId: 1 },
    {
        unique: true,
        partialFilterExpression: {
            status: "PENDING",
            inviteeUserId: { $type: "objectId" },
        },
    },
);
sessionInvitationSchema.index(
    { sessionId: 1, inviteeEmail: 1 },
    {
        unique: true,
        partialFilterExpression: {
            status: "PENDING",
            inviteeEmail: { $type: "string" },
        },
    },
);

const SessionInvitation = mongoose.model("SessionInvitation", sessionInvitationSchema);
export default SessionInvitation;
