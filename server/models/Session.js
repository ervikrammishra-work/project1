import mongoose from "mongoose";

const sessionSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
        trim: true,
        minlength: 1,
        maxlength: 120,
    },
    description: {
        type: String,
        default: "",
        maxlength: 2000,
    },
    ownerId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        immutable: true,
    },
    status: {
        type: String,
        enum: ["ACTIVE", "ENDED"],
        default: "ACTIVE",
        required: true,
    },
    joinPolicy: {
        type: String,
        enum: ["INVITE_ONLY", "REQUEST_TO_JOIN"],
        default: "INVITE_ONLY",
        required: true,
    },
    endedAt: {
        type: Date,
        default: null,
    },
    activityVersion: {
        type: Number,
        default: 0,
        min: 0,
    },
}, { timestamps: true });

sessionSchema.index({ ownerId: 1, status: 1, updatedAt: -1 });

const Session = mongoose.model("Session", sessionSchema);
export default Session;
