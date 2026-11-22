import mongoose from "mongoose";
import Notification from "../models/Notification.js";
import { SessionServiceError } from "../lib/sessionErrors.js";
import { emitToUser } from "../lib/sessionRealtime.js";

export const serializeNotification = (notification) => ({
    _id: notification._id,
    type: notification.type,
    title: notification.title,
    message: notification.message,
    sessionId: notification.sessionId,
    invitationId: notification.invitationId,
    invitationStatus: notification.invitationStatus,
    readAt: notification.readAt,
    createdAt: notification.createdAt,
    updatedAt: notification.updatedAt,
});

export const publishNotification = (recipientId, event, notification) => {
    try {
        return emitToUser(recipientId, event, serializeNotification(notification));
    } catch {
        console.error("Notification socket delivery failed");
        return false;
    }
};

const requireValidUserId = (userId) => {
    if (!mongoose.isValidObjectId(userId)) {
        throw new SessionServiceError(400, "Invalid user id");
    }
};

export const listNotifications = async (recipientId, { page = 1, limit = 20 } = {}) => {
    requireValidUserId(recipientId);
    const filter = { recipient: recipientId };
    const [notifications, total, unreadCount] = await Promise.all([
        Notification.find(filter)
            .sort({ createdAt: -1, _id: -1 })
            .skip((page - 1) * limit)
            .limit(limit)
            .lean(),
        Notification.countDocuments(filter),
        Notification.countDocuments({ ...filter, readAt: null }),
    ]);
    return {
        notifications: notifications.map(serializeNotification),
        page,
        limit,
        total,
        unreadCount,
    };
};

export const getUnreadCount = async (recipientId) => {
    requireValidUserId(recipientId);
    return Notification.countDocuments({ recipient: recipientId, readAt: null });
};

export const markNotificationRead = async (recipientId, notificationId) => {
    const notification = await Notification.findOneAndUpdate(
        { _id: notificationId, recipient: recipientId },
        { $set: { readAt: new Date() } },
        { new: true, runValidators: true },
    );
    if (!notification) throw new SessionServiceError(404, "Notification not found");
    publishNotification(recipientId, "notification:updated", notification);
    return serializeNotification(notification);
};

export const markAllNotificationsRead = async (recipientId) => {
    const now = new Date();
    const unread = await Notification.find({ recipient: recipientId, readAt: null }).lean();
    const result = await Notification.updateMany(
        { recipient: recipientId, readAt: null },
        { $set: { readAt: now } },
    );
    for (const notification of unread) {
        publishNotification(recipientId, "notification:updated", {
            ...notification,
            readAt: now,
            updatedAt: now,
        });
    }
    return result.modifiedCount ?? result.nModified ?? 0;
};
