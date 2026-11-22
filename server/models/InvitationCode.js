import mongoose from "mongoose";

const invitationCodeSchema = new mongoose.Schema({
    sessionId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Session",
        required: true,
        immutable: true,
    },
    createdBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        immutable: true,
    },
    codeHash: {
        type: String,
        required: true,
        unique: true,
        select: false,
        immutable: true,
    },
    status: {
        type: String,
        enum: ["ACTIVE", "REDEEMED", "REVOKED", "EXPIRED"],
        default: "ACTIVE",
        required: true,
    },
    expiresAt: {
        type: Date,
        required: true,
    },
    redeemedAt: {
        type: Date,
        default: null,
    },
    redeemedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null,
    },
    revokedAt: {
        type: Date,
        default: null,
    },
}, { timestamps: true });

invitationCodeSchema.index({ sessionId: 1, createdAt: -1 });
invitationCodeSchema.index({ sessionId: 1, status: 1, expiresAt: 1 });

const InvitationCode = mongoose.model("InvitationCode", invitationCodeSchema);
export default InvitationCode;
