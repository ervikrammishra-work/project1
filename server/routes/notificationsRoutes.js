import express from "express";
import {
    acceptInvitationNotification,
    declineInvitationNotification,
    listNotifications,
    markAllRead,
    markRead,
    unreadCount,
} from "../controllers/notificationController.js";
import { protectRoute } from "../middleware/auth.js";
import { protectCsrf } from "../middleware/csrf.js";
import {
    validateEmptyNotificationBody,
    validateNotificationId,
    validateNotificationPagination,
} from "../middleware/notificationValidation.js";

const notificationsRoutes = express.Router();

notificationsRoutes.use(protectRoute, protectCsrf);
notificationsRoutes.get("/", validateNotificationPagination, listNotifications);
notificationsRoutes.get("/unread-count", unreadCount);
notificationsRoutes.post("/read-all", validateEmptyNotificationBody, markAllRead);
notificationsRoutes.patch(
    "/:notificationId/read",
    validateNotificationId,
    validateEmptyNotificationBody,
    markRead,
);
notificationsRoutes.post(
    "/:notificationId/accept",
    validateNotificationId,
    validateEmptyNotificationBody,
    acceptInvitationNotification,
);
notificationsRoutes.post(
    "/:notificationId/decline",
    validateNotificationId,
    validateEmptyNotificationBody,
    declineInvitationNotification,
);

export default notificationsRoutes;
