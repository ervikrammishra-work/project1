import mongoose from "mongoose";

const sessionAiArtifactSchema = new mongoose.Schema({
    sessionId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Session",
        required: true,
        immutable: true,
    },
    requestedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        immutable: true,
    },
    type: {
        type: String,
        enum: ["SUMMARY", "MEETING_NOTES", "ACTION_ITEMS", "DECISIONS", "ANSWER"],
        required: true,
        immutable: true,
    },
    question: {
        type: String,
        default: null,
        immutable: true,
    },
    content: {
        type: mongoose.Schema.Types.Mixed,
        required: true,
        immutable: true,
    },
    idempotencyKey: {
        type: String,
        required: true,
        immutable: true,
    },
    inputHash: {
        type: String,
        required: true,
        immutable: true,
    },
    model: {
        type: String,
        required: true,
        immutable: true,
    },
    promptVersion: {
        type: String,
        required: true,
        immutable: true,
    },
    sourceMessageCount: {
        type: Number,
        required: true,
        min: 0,
        immutable: true,
    },
    contextTruncated: {
        type: Boolean,
        required: true,
        immutable: true,
    },
    contextWindow: {
        type: mongoose.Schema.Types.Mixed,
        default: null,
        immutable: true,
    },
}, { timestamps: { createdAt: true, updatedAt: false } });

sessionAiArtifactSchema.index({ sessionId: 1, type: 1, createdAt: -1 });
sessionAiArtifactSchema.index({ sessionId: 1, requestedBy: 1, createdAt: -1 });
sessionAiArtifactSchema.index(
    { sessionId: 1, requestedBy: 1, idempotencyKey: 1 },
    { unique: true },
);

const SessionAiArtifact = mongoose.model("SessionAiArtifact", sessionAiArtifactSchema);
export default SessionAiArtifact;
