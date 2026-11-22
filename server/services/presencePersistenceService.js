import User from "../models/User.js";

export const persistConfirmedLastSeen = async (userId, timestamp) => {
    if (!Number.isFinite(timestamp)) return false;
    const candidate = new Date(timestamp);
    if (Number.isNaN(candidate.getTime())) return false;
    try {
        await User.updateOne({
            _id: userId,
            $or: [
                { lastSeen: null },
                { lastSeen: { $exists: false } },
                { lastSeen: { $lt: candidate } },
            ],
        }, {
            $set: { lastSeen: candidate },
        });
        return true;
    } catch (error) {
        console.error("MongoDB lastSeen persistence failed", {
            name: error?.name,
        });
        return false;
    }
};

export const getPersistedLastSeen = async (userId) => {
    try {
        const user = await User.findById(userId).select("lastSeen").lean();
        return user?.lastSeen ? user.lastSeen.getTime() : null;
    } catch (error) {
        console.error("MongoDB lastSeen lookup failed", { name: error?.name });
        return null;
    }
};
