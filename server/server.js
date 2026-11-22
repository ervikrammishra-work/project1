import "dotenv/config";


import express from 'express';

import http from 'http';
import mongoose from "mongoose";
import cors from 'cors';
import { connectDB } from './lib/db.js';
import userRoutes from './routes/userRoutes.js';
import messageRoutes from './routes/messagesRoutes.js';
import sessionsRoutes from './routes/sessionsRoutes.js';
import invitationsRoutes from './routes/invitationsRoutes.js';
import invitationCodesRoutes from './routes/invitationCodesRoutes.js';
import notificationsRoutes from './routes/notificationsRoutes.js';
import { Server } from "socket.io" ;
import Redis from "ioredis";
import { createAdapter } from "@socket.io/redis-adapter";
import { authenticateSocket } from "./middleware/socketAuth.js";
import { assertServerConfig, getAllowedOrigins } from "./lib/serverConfig.js";
import { getAiConfigStatus } from "./lib/aiConfig.js";
import { configureSessionRealtime, userSocketRoomName } from "./lib/sessionRealtime.js";
import redisClient, {
    closeRedisCache,
    initializeRedisCache,
} from "./lib/redis.js";
import notificationQueue, {
    closeNotificationQueue,
    initializeNotificationQueue,
} from "./queues/notificationqueues.js";
import {
    readPositiveTimeout,
    waitForRedisReady,
    waitForAdapterSubscriptions,
} from "./lib/redisLifecycle.js";
import { installApiGracefulShutdown } from "./lib/serverLifecycle.js";
import {
    registerUserSocket,
    unregisterUserSocket,
    userSocketMap,
} from "./lib/userPresence.js";
import { registerSessionSocketHandlers } from "./socket/sessionHandlers.js";
import {
    initializeSharedPresence,
    closeSharedPresence,
    reRegisterLocalSockets,
} from "./lib/presenceRedis.js";
import {
    authorizePresenceLookup,
    getAuthorizedPresenceUserIds,
} from "./services/presenceAuthorizationService.js";
import {
    getPersistedLastSeen,
    persistConfirmedLastSeen,
} from "./services/presencePersistenceService.js";

assertServerConfig();
console.info("Session AI configuration", getAiConfigStatus());

const app = express();
const server = http.createServer(app);
const allowedOrigins = getAllowedOrigins();
if (process.env.TRUST_PROXY_HOPS) {
    const proxyHops = Number(process.env.TRUST_PROXY_HOPS);
    if (!Number.isInteger(proxyHops) || proxyHops < 1) {
        throw new Error("TRUST_PROXY_HOPS must be a positive integer");
    }
    app.set("trust proxy", proxyHops);
}
const corsOptions = {
    origin: allowedOrigins,
    credentials: true,
};

const redisPubClient = new Redis(process.env.REDIS_URL, {
    maxRetriesPerRequest: null,
});
const redisSubClient = redisPubClient.duplicate();

const logRedisError = (connectionName) => (error) => {
    console.error("Socket.IO Redis connection error", {
        connection: connectionName,
        name: error?.name,
    });
};

redisPubClient.on("error", logRedisError("publisher"));
redisSubClient.on("error", logRedisError("subscriber"));

const redisStartupTimeoutMs = readPositiveTimeout(
    "REDIS_STARTUP_TIMEOUT_MS",
    10000,
);
const shutdownTimeoutMs = readPositiveTimeout(
    "SHUTDOWN_TIMEOUT_MS",
    10000,
);

try {
    await initializeRedisCache();
    await waitForRedisReady(
        [redisPubClient, redisSubClient],
        redisStartupTimeoutMs,
    );
} catch (error) {
    console.error("Socket.IO Redis startup failed", { name: error?.name });
    await Promise.allSettled([
        redisPubClient.quit(),
        redisSubClient.quit(),
        closeRedisCache(),
    ]);
    throw error;
}

//initialise socket.io
export const io = new Server(server, {
    cors: corsOptions,
    allowRequest: (request, callback) => {
        const origin = request.headers.origin;
        callback(null, !origin || allowedOrigins.includes(origin));
    },
});
io.adapter(createAdapter(redisPubClient, redisSubClient));
try {
    await waitForAdapterSubscriptions(
        redisSubClient,
        redisStartupTimeoutMs,
    );
} catch (error) {
    console.error("Socket.IO adapter subscription startup failed", {
        name: error?.name,
    });
    await new Promise((resolve) => io.close(() => resolve()));
    await Promise.allSettled([
        redisPubClient.quit(),
        redisSubClient.quit(),
        closeRedisCache(),
    ]);
    throw error;
}
configureSessionRealtime(io);
let sharedPresence;
const broadcastAuthorizedPresenceSnapshot = async (subjectUserId) => {
    const recipients = await getAuthorizedPresenceUserIds(subjectUserId);
    await Promise.all(recipients.map(async (recipientId) => {
        const visibleIds = await getAuthorizedPresenceUserIds(recipientId);
        const presences = await sharedPresence.getPresences(visibleIds);
        io.to(`user:${recipientId}`).emit(
            "getOnlineUsers",
            Object.values(presences)
                .filter((presence) => presence.state === "ONLINE")
                .map((presence) => presence.userId),
        );
    }));
};
const broadcastAuthorizedPresenceEvent = async (subjectUserId, event, payload) => {
    const recipients = await getAuthorizedPresenceUserIds(subjectUserId);
    for (const recipientId of recipients) {
        io.to(`user:${recipientId}`).emit(event, payload);
    }
};
try {
    const presenceTtlMs = readPositiveTimeout("PRESENCE_SOCKET_TTL_MS", 60000);
    sharedPresence = initializeSharedPresence({
        url: process.env.REDIS_URL,
        socketTtlMs: presenceTtlMs,
    });
    await sharedPresence.ready(redisStartupTimeoutMs);
    presenceReconcileInterval = setInterval(() => {
        void sharedPresence.reconcileAll()
            .then(async (results) => {
                for (const result of results) {
                    if (!result.transitioned) continue;
                    if (result.lastSeen) {
                        await persistConfirmedLastSeen(
                            result.userId,
                            result.lastSeen,
                        );
                    }
                    await broadcastAuthorizedPresenceSnapshot(result.userId);
                    await broadcastAuthorizedPresenceEvent(
                        result.userId,
                        "presence:offline",
                        { userId: result.userId, lastSeen: result.lastSeen },
                    );
                }
            })
            .catch((error) => {
                console.error("Redis presence reconciliation failed", {
                    name: error?.name,
                });
            });
    }, Math.max(5000, sharedPresence.socketTtlMs * 2));
    presenceReconcileInterval.unref?.();
    presenceReadyHandler = () => {
        void (async () => {
            const results = await reRegisterLocalSockets(
                sharedPresence,
                localPresenceSockets,
            );
            for (const result of results) {
                if (result.stale) {
                    localPresenceSockets.delete(result.socketId);
                }
            }
            const transitioned = results.find((result) => result.transitioned);
            if (transitioned) {
                await broadcastAuthorizedPresenceSnapshot(transitioned.userId);
                await broadcastAuthorizedPresenceEvent(
                    transitioned.userId,
                    "presence:online",
                    { userId: transitioned.userId, lastSeen: null },
                );
            }
        })();
    };
    sharedPresence.client.on("ready", presenceReadyHandler);
} catch (error) {
    console.error("Redis presence startup failed", { name: error?.name });
    await new Promise((resolve) => io.close(() => resolve()));
    await Promise.allSettled([
        redisPubClient.quit(),
        redisSubClient.quit(),
        closeRedisCache(),
        closeNotificationQueue(),
        closeSharedPresence(),
    ]);
    throw error;
}

let notificationQueueRedisConnection = null;
try {
    const notificationQueueResources = await initializeNotificationQueue(
        redisStartupTimeoutMs,
    );
    notificationQueueRedisConnection =
        notificationQueueResources.notificationQueueRedisConnection;
} catch (error) {
    console.error("Notification queue startup failed", { name: error?.name });
    await new Promise((resolve) => io.close(() => resolve()));
    await Promise.allSettled([
        redisPubClient.quit(),
        redisSubClient.quit(),
        closeRedisCache(),
        closeNotificationQueue(),
    ]);
    throw error;
}

io.use(authenticateSocket);
const localPresenceSockets = new Map();
let presenceReadyHandler;
let presenceReconcileInterval;

//socket.io connection handler
io.on("connection", async (socket) => {
    const userId = socket.data.userId;
    console.log(`User connected: ${userId}`);
    let tracked = false;
    let heartbeatInterval;
    socket.on("disconnect", () => {
        console.log(`User disconnected: ${userId}`);
        localPresenceSockets.delete(socket.id);
        if (heartbeatInterval) clearInterval(heartbeatInterval);
        if (!tracked) return;
        void sharedPresence.unregister(userId, socket.id)
            .then(async (result) => {
                unregisterUserSocket(userId, socket.id);
                if (!result.transitioned) return;
                if (result.lastSeen) {
                    await persistConfirmedLastSeen(userId, result.lastSeen);
                }
                await broadcastAuthorizedPresenceSnapshot(userId);
                await broadcastAuthorizedPresenceEvent(
                    userId,
                    "presence:offline",
                    { userId, lastSeen: result.lastSeen },
                );
            })
            .catch((error) => {
                console.error("Redis presence disconnect cleanup failed", {
                    name: error?.name,
                });
            });
    });

    try {
        await socket.join(userSocketRoomName(userId));
    } catch {
        console.error("User socket room setup failed");
        socket.disconnect(true);
        return;
    }
    if (!socket.connected) return;

    try {
        const presenceResult = await sharedPresence.register(userId, socket.id);
        tracked = true;
        localPresenceSockets.set(socket.id, { socket, userId });
        registerUserSocket(userId, socket.id);
        heartbeatInterval = setInterval(() => {
            void (async () => {
                try {
                    const heartbeatRestored = await sharedPresence.heartbeat(userId, socket.id);
                    if (!heartbeatRestored) {
                        await sharedPresence.register(userId, socket.id);
                    }
                } catch (error) {
                    console.error("Redis presence heartbeat failed", {
                        name: error?.name,
                    });
                }
            })();
        }, Math.max(1000, Math.floor(
            (sharedPresence.socketTtlMs ?? 60000) / 3,
        )));
        heartbeatInterval.unref?.();

        if (presenceResult.transitioned) {
            await broadcastAuthorizedPresenceSnapshot(userId);
            await broadcastAuthorizedPresenceEvent(
                userId,
                "presence:online",
                { userId, lastSeen: null },
            );
        } else {
            const visibleIds = await getAuthorizedPresenceUserIds(userId);
            const presences = await sharedPresence.getPresences(visibleIds);
            socket.emit("getOnlineUsers", Object.values(presences)
                .filter((presence) => presence.state === "ONLINE")
                .map((presence) => presence.userId));
        }
    } catch (error) {
        console.error("Redis presence registration failed", { name: error?.name });
        tracked = false;
        socket.emit("presence:error", {
            success: false,
            message: "Presence unavailable",
        });
    }

    socket.on("presence:get", async (payload, callback) => {
        const rawIds = Array.isArray(payload?.userIds)
            ? payload.userIds
            : payload?.userId
                ? [payload.userId]
                : [];
        const userIds = rawIds.filter((id) =>
            typeof id === "string" && /^[a-f\d]{24}$/i.test(id),
        ).slice(0, 100);
        if (rawIds.length > 100) {
            if (typeof callback === "function") {
                callback({ success: false, message: "Too many presence requests" });
            }
            return;
        }
        try {
            const authorizedIds = await authorizePresenceLookup(userId, userIds);
            const presences = await sharedPresence.getPresences(authorizedIds);
            for (const presence of Object.values(presences)) {
                if (presence.state !== "UNKNOWN") continue;
                presence.lastSeen = await getPersistedLastSeen(presence.userId);
            }
            if (typeof callback === "function") {
                callback({ success: true, presences });
            }
        } catch (error) {
            console.error("Redis presence lookup failed", { name: error?.name });
            if (typeof callback === "function") {
                callback({ success: false, message: "Presence unavailable" });
            }
        }
    });

    if (!socket.connected) return;
    registerSessionSocketHandlers(io, socket);
});

//middleware
app.use(express.json({limit: '4mb'}));
app.use(cors({
    ...corsOptions,
    allowedHeaders: ["Content-Type", "Authorization", "X-CSRF-Token"],
}));

//routes setup
app.use('/api/status', (req, res) => {res.send('Server is running')});
app.use('/api/auth', userRoutes);
app.use("/api/messages" ,messageRoutes);
app.use("/api/sessions", sessionsRoutes);
app.use("/api/invitations", invitationsRoutes);
app.use("/api/invitation-codes", invitationCodesRoutes);
app.use("/api/notifications", notificationsRoutes);

//connect to database


await connectDB();

const PORT = process.env.PORT || 4999;

if (!process.env.VERCEL) {
    server.listen(PORT, () => {
        console.log("Server is running on port " + PORT);
    });
}

const apiLifecycle = process.env.VERCEL
    ? null
    : installApiGracefulShutdown({
        io,
        httpServer: server,
        redisClients: [
            { name: "Cache", client: redisClient },
            { name: "Socket.IO publisher", client: redisPubClient },
            { name: "Socket.IO subscriber", client: redisSubClient },
        ],
        notificationQueue,
        notificationQueueRedis: null,
        presenceCleanup: async () => {
            if (presenceReconcileInterval) clearInterval(presenceReconcileInterval);
            if (presenceReadyHandler) {
                sharedPresence?.client?.off("ready", presenceReadyHandler);
            }
            localPresenceSockets.clear();
            await closeSharedPresence();
        },
        mongoose,
        shutdownTimeoutMs,
    });

export const shutdownServer = apiLifecycle
    ? () => apiLifecycle.shutdown()
    : async () => {};

export default app;
export {
    app,
    server,
    userSocketMap,
    redisPubClient,
    redisSubClient,
};
