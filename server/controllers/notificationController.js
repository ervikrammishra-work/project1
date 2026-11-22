import { SessionServiceError } from "../lib/sessionErrors.js";
import * as notificationService from "../services/notificationService.js";
import * as sessionService from "../services/sessionService.js";

const respond = (handler) => async (req, res) => {
    try {
        return res.status(200).json({ success: true, ...(await handler(req)) });
    } catch (error) {
        if (error instanceof SessionServiceError) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        console.error("Notification request failed");
        return res.status(500).json({ success: false, message: "Notification request failed" });
    }
};

const recipientId = (req) => req.user._id;

export const listNotifications = respond(async (req) => notificationService.listNotifications(
    recipientId(req),
    { page: Number(req.query.page ?? 1), limit: Number(req.query.limit ?? 20) },
));

export const unreadCount = respond(async (req) => ({
    unreadCount: await notificationService.getUnreadCount(recipientId(req)),
}));

export const markRead = respond(async (req) => ({
    notification: await notificationService.markNotificationRead(
        recipientId(req),
        req.params.notificationId,
    ),
}));

export const markAllRead = respond(async (req) => ({
    updatedCount: await notificationService.markAllNotificationsRead(recipientId(req)),
}));

export const acceptInvitationNotification = respond(async (req) => ({
    membership: await sessionService.acceptInvitationNotification(
        req.params.notificationId,
        req.user,
    ),
}));

export const declineInvitationNotification = respond(async (req) => ({
    notification: await sessionService.declineInvitationNotification(
        req.params.notificationId,
        req.user,
    ),
}));
