import Membership from "../models/Membership.js";

let socketServer;

export const SESSION_ROOM_PREFIX = "session:";
export const USER_SOCKET_ROOM_PREFIX = "user:";

export const sessionRoomName = (sessionId) => `${SESSION_ROOM_PREFIX}${sessionId}`;
export const userSocketRoomName = (userId) => `${USER_SOCKET_ROOM_PREFIX}${userId}`;

export const configureSessionRealtime = (io) => {
    socketServer = io;
};

export const emitToUser = (userId, event, payload) => {
    if (!socketServer) return false;
    try {
        socketServer.to(userSocketRoomName(userId)).emit(event, payload);
        return true;
    } catch {
        console.error("User socket notification failed");
        return false;
    }
};

export const emitToSession = (sessionId, event, payload) => {
    if (!socketServer) return false;
    try {
        socketServer.to(sessionRoomName(sessionId)).emit(event, payload);
        return true;
    } catch {
        console.error("Session invitation broadcast failed");
        return false;
    }
};

const getActiveMemberRooms = async (sessionId) => {
    const memberships = await Membership.find({
        sessionId,
        status: "ACTIVE",
    }).select("userId").lean();
    return {
        userIds: new Set(memberships.map(({ userId }) => userId.toString())),
        rooms: [...new Set(memberships.map(({ userId }) => userSocketRoomName(userId)))],
    };
};

export const emitPersistedSessionMessage = async (sessionId, message) => {
    if (!socketServer) return false;
    try {
        const { rooms } = await getActiveMemberRooms(sessionId);
        if (rooms.length === 0) return true;
        socketServer.to(rooms).emit("session:message-created", message);
        return true;
    } catch {
        console.error("Session message broadcast failed");
        return false;
    }
};

export const removeSessionMemberSockets = async (sessionId, userId) => {
    if (!socketServer) return;
    const room = sessionRoomName(sessionId);
    const payload = { sessionId: sessionId.toString(), userId: userId.toString() };
    try {
        socketServer.to(room).emit("session:member-removed", payload);
        socketServer.to(userSocketRoomName(userId)).emit("session:access-revoked", payload);
        const sockets = await socketServer.in(userSocketRoomName(userId)).fetchSockets();
        await Promise.all(sockets.map(async (socket) => {
            await socket.leave(room);
            socket.data?.sessionRooms?.delete(sessionId.toString());
        }));
        await broadcastSessionPresence(sessionId);
    } catch {
        console.error("Session socket access revocation failed");
    }
};

export const removeSessionRoomSockets = async (sessionId, endedAt = null) => {
    if (!socketServer) return;
    const room = sessionRoomName(sessionId);
    try {
        const sessionIdString = sessionId.toString();
        const sockets = await socketServer.in(room).fetchSockets();
        socketServer.to(room).emit("session:ended", {
            sessionId: sessionIdString,
            status: "ENDED",
            endedAt,
        });
        await Promise.all(sockets.map(async (socket) => {
            await socket.leave(room);
            socket.data?.sessionRooms?.delete(sessionIdString);
        }));
    } catch {
        console.error("Ended session socket cleanup failed");
    }
};

export const broadcastSessionPresence = async (sessionId) => {
    if (!socketServer) return;
    const room = sessionRoomName(sessionId);
    try {
        const { userIds, rooms } = await getActiveMemberRooms(sessionId);
        if (rooms.length === 0) return;
        const sockets = await socketServer.in(room).fetchSockets();
        const activeSocketUserIds = [...new Set(
            sockets
                .map((socket) => socket.data.userId?.toString())
                .filter((userId) => userIds.has(userId)),
        )];
        socketServer.to(rooms).emit("session:presence", { sessionId, userIds: activeSocketUserIds });
    } catch {
        console.error("Session presence update failed");
    }
};
