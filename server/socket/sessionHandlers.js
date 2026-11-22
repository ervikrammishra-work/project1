import mongoose from "mongoose";
import { SessionServiceError } from "../lib/sessionErrors.js";
import {
    broadcastSessionPresence,
    sessionRoomName,
} from "../lib/sessionRealtime.js";
import { authorizeSessionMember } from "../services/sessionService.js";

const validSessionId = (sessionId) =>
    typeof sessionId === "string"
    && /^[a-f\d]{24}$/i.test(sessionId)
    && mongoose.isValidObjectId(sessionId);

const acknowledge = (callback, result) => {
    if (typeof callback === "function") callback(result);
};

const denied = (callback, socket, message = "Session access denied") => {
    const error = { success: false, message };
    acknowledge(callback, error);
    socket.emit("session:error", error);
};

export const registerSessionSocketHandlers = (io, socket) => {
    socket.data.sessionRooms ??= new Set();

    socket.on("session:subscribe", async (payload, callback) => {
        const sessionId = payload?.sessionId;
        if (!validSessionId(sessionId)) {
            return denied(callback, socket, "Invalid sessionId");
        }
        const room = sessionRoomName(sessionId);
        try {
            const { session } = await authorizeSessionMember(sessionId, socket.data.userId);
            if (session.status !== "ACTIVE") {
                throw new SessionServiceError(409, "Session has ended");
            }
            await socket.join(room);
            socket.data.sessionRooms.add(sessionId);
            const currentAccess = await authorizeSessionMember(sessionId, socket.data.userId);
            if (currentAccess.session.status !== "ACTIVE") {
                throw new SessionServiceError(409, "Session has ended");
            }
            await broadcastSessionPresence(sessionId);
            return acknowledge(callback, { success: true, sessionId });
        } catch (error) {
            await socket.leave(room);
            socket.data.sessionRooms.delete(sessionId);
            await broadcastSessionPresence(sessionId);
            if (error instanceof SessionServiceError) {
                return denied(callback, socket, error.message);
            }
            console.error("Session socket subscription failed");
            return denied(callback, socket, "Unable to subscribe to session");
        }
    });

    socket.on("session:unsubscribe", async (payload, callback) => {
        const sessionId = payload?.sessionId;
        if (!validSessionId(sessionId)) {
            return denied(callback, socket, "Invalid sessionId");
        }
        const room = sessionRoomName(sessionId);
        if (!socket.data.sessionRooms.has(sessionId)) {
            return acknowledge(callback, { success: true, sessionId });
        }
        await socket.leave(room);
        socket.data.sessionRooms.delete(sessionId);
        await broadcastSessionPresence(sessionId);
        return acknowledge(callback, { success: true, sessionId });
    });

    socket.on("disconnecting", () => {
        for (const sessionId of socket.data.sessionRooms) {
            void broadcastSessionPresence(sessionId);
        }
        socket.data.sessionRooms.clear();
    });
};
