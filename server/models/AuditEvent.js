import mongoose from "mongoose";

const auditEventSchema = new mongoose.Schema({
    sessionId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Session",
        required: true,
        immutable: true,
    },
    actorId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        immutable: true,
    },
    targetUserId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null,
        immutable: true,
    },
    action: {
        type: String,
        enum: [
            "SESSION_CREATED",
            "SESSION_UPDATED",
            "SESSION_ENDED",
            "INVITATION_CREATED",
            "INVITATION_REVOKED",
            "INVITATION_ACCEPTED",
            "JOIN_REQUESTED",
            "JOIN_APPROVED",
            "JOIN_REJECTED",
            "ROLE_CHANGED",
            "MEMBER_REMOVED",
            "MEMBER_LEFT",
        ],
        required: true,
        immutable: true,
    },
    metadata: {
        type: mongoose.Schema.Types.Mixed,
        default: {},
        immutable: true,
    },
}, { timestamps: { createdAt: true, updatedAt: false } });

auditEventSchema.index({ sessionId: 1, createdAt: -1 });
auditEventSchema.index({ actorId: 1, createdAt: -1 });

const AuditEvent = mongoose.model("AuditEvent", auditEventSchema);
export default AuditEvent;
