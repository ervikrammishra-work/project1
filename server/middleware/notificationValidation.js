import mongoose from "mongoose";

const invalid = (res, message) => res.status(400).json({ success: false, message });

export const validateNotificationId = (req, res, next) => {
    const { notificationId } = req.params;
    if (
        typeof notificationId !== "string"
        || !/^[a-f\d]{24}$/i.test(notificationId)
        || !mongoose.isValidObjectId(notificationId)
    ) {
        return invalid(res, "Invalid notificationId");
    }
    return next();
};

export const validateNotificationPagination = (req, res, next) => {
    const { page, limit } = req.query;
    if (
        (page !== undefined && (!/^\d+$/.test(page) || Number(page) < 1 || Number(page) > 100000))
        || (
            limit !== undefined
            && (!/^\d+$/.test(limit) || Number(limit) < 1 || Number(limit) > 100)
        )
    ) {
        return invalid(res, "Invalid notification pagination parameters");
    }
    return next();
};

export const validateEmptyNotificationBody = (req, res, next) => {
    const body = req.body ?? {};
    if (
        body === null
        || typeof body !== "object"
        || Array.isArray(body)
        || Object.keys(body).length > 0
    ) {
        return invalid(res, "Request body must be empty");
    }
    return next();
};
