import { Queue } from "bullmq";
import Redis from "ioredis";
import { withDeadline } from "../lib/redisLifecycle.js";

let notificationQueue;
let notificationQueueRedisConnection;
let initializationPromise;

export const initializeNotificationQueue = (startupTimeoutMs) => {
    if (notificationQueue) return Promise.resolve({
        notificationQueue,
        notificationQueueRedisConnection,
    });
    if (initializationPromise) return initializationPromise;

    initializationPromise = (async () => {
        const redisConnection = new Redis(process.env.REDIS_URL, {
            maxRetriesPerRequest: null,
        });
        notificationQueueRedisConnection = redisConnection;
        redisConnection.on("error", (error) => {
            console.error("Notification queue Redis connection error", {
                name: error?.name,
            });
        });

        try {
            const queue = new Queue("notification", {
                connection: redisConnection,
            });
            notificationQueue = queue;
            queue.on("error", (error) => {
                console.error("Notification queue error", { name: error?.name });
            });

            await withDeadline(
                () => queue.waitUntilReady(),
                startupTimeoutMs,
                () => new Error("Notification queue startup timed out"),
            );
            return { notificationQueue: queue, notificationQueueRedisConnection: redisConnection };
        } catch (error) {
            await closeNotificationQueue();
            throw error;
        }
    })();

    return initializationPromise;
};

export const closeNotificationQueue = async () => {
    if (notificationQueue) {
        try {
            await notificationQueue.close();
        } catch {
            try {
                notificationQueue.disconnect();
            } catch {
                // Preserve the original shutdown/startup error.
            }
        }
    }
    notificationQueue = null;

    if (notificationQueueRedisConnection) {
        try {
            await notificationQueueRedisConnection.quit();
        } catch {
            try {
                notificationQueueRedisConnection.disconnect();
            } catch {
                // Preserve the original shutdown/startup error.
            }
        }
    }
    notificationQueueRedisConnection = null;
    initializationPromise = null;
};

const queueProxy = {
    add: (...args) => {
        if (!notificationQueue) {
            throw new Error("Notification queue is not initialized");
        }
        return notificationQueue.add(...args);
    },
    close: () => closeNotificationQueue(),
    disconnect: () => {
        try {
            notificationQueue?.disconnect?.();
        } finally {
            notificationQueueRedisConnection?.disconnect?.();
        }
    },
};

export { notificationQueue, notificationQueueRedisConnection };
export default queueProxy;