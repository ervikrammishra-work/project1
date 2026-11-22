import mongoose from "mongoose";

const membershipSchema = new mongoose.Schema({
    sessionId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Session",
        required: true,
        immutable: true,
    },
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        immutable: true,
    },
    role: {
        type: String,
        enum: ["OWNER", "ADMIN", "MEMBER"],
        required: true,
        default: "MEMBER",
    },
    status: {
        type: String,
        enum: ["ACTIVE", "PENDING", "REJECTED", "REMOVED"],
        required: true,
        default: "PENDING",
    },
    joinedAt: {
        type: Date,
        default: null,
    },
}, { timestamps: true });

membershipSchema.index({ sessionId: 1, userId: 1 }, { unique: true });
membershipSchema.index(
    { sessionId: 1, role: 1 },
    { unique: true, partialFilterExpression: { role: "OWNER" } },
);
membershipSchema.index({ sessionId: 1, status: 1, role: 1 });
membershipSchema.index({ userId: 1, status: 1, updatedAt: -1 });

const Membership = mongoose.model("Membership", membershipSchema);
export default Membership;
