import {
    ShutdownTimeoutError,
    withDeadline,
} from "./redisLifecycle.js";

export const installApiGracefulShutdown = ({
    io,
    httpServer,
    redisClients,
    notificationQueue,
    notificationQueueRedis,
    presenceCleanup,
    mongoose,
    processObject = process,
    shutdownTimeoutMs,
    logger = console,
}) => {
    let shutdownPromise;

    const closeOne = async (name, operation) => {
        try {
            await operation();
        } catch (error) {
            logger.error(`${name} shutdown failed`, { name: error?.name });
        }
    };

    const cleanup = async () => {
        await closeOne("Socket.IO", () => new Promise((resolve) => {
            io.close((error) => {
                if (error) {
                    logger.error("HTTP server shutdown failed", { name: error?.name });
                }
                resolve();
            });
        }));

        if (httpServer.listening) {
            await closeOne("HTTP server", () => new Promise((resolve, reject) => {
                httpServer.close((error) => error ? reject(error) : resolve());
            }));
        }

        await Promise.all((redisClients ?? []).map(({ name, client }) =>
            closeOne(`${name} Redis`, () => client.quit()),
        ));

        await closeOne("Notification queue", () => notificationQueue?.close());
        await closeOne("Notification queue Redis", () =>
            notificationQueueRedis?.quit(),
        );
        await closeOne("Redis presence", () => presenceCleanup?.());
        await closeOne("MongoDB", () => mongoose?.disconnect());
    };

    const forcedCleanup = async () => {
        try {
            io?.disconnectSockets?.(true);
        } catch (error) {
            logger.error("Forced Socket.IO disconnect failed", { name: error?.name });
        }
        try {
            io?.engine?.close?.();
        } catch (error) {
            logger.error("Forced Engine.IO close failed", { name: error?.name });
        }
        try {
            httpServer?.closeAllConnections?.();
        } catch (error) {
            logger.error("Forced HTTP connection close failed", { name: error?.name });
        }
        try {
            httpServer?.close?.();
        } catch (error) {
            logger.error("Forced HTTP close failed", { name: error?.name });
        }

        await Promise.all((redisClients ?? []).map(async ({ name, client }) => {
            try {
                client?.disconnect?.(false);
            } catch (error) {
                logger.error(`Forced ${name} Redis disconnect failed`, {
                    name: error?.name,
                });
            }
        }));

        try {
            notificationQueue?.disconnect?.();
        } catch (error) {
            logger.error("Forced notification queue disconnect failed", {
                name: error?.name,
            });
        }
        try {
            notificationQueueRedis?.disconnect?.();
        } catch (error) {
            logger.error("Forced notification queue Redis disconnect failed", {
                name: error?.name,
            });
        }
        await closeOne("MongoDB forced cleanup", () => mongoose?.disconnect?.());
    };

    const shutdown = () => {
        if (shutdownPromise) return shutdownPromise;
        shutdownPromise = (async () => {
            try {
                await withDeadline(
                    cleanup,
                    shutdownTimeoutMs,
                    () => new ShutdownTimeoutError(),
                );
                processObject.exitCode = 0;
            } catch (error) {
                if (error instanceof ShutdownTimeoutError) {
                    logger.error("Graceful shutdown deadline exceeded");
                } else {
                    logger.error("API shutdown failed", { name: error?.name });
                }
                processObject.exitCode = 1;

                await Promise.race([
                    forcedCleanup(),
                    new Promise((resolve) => {
                        const timer = setTimeout(resolve, 250);
                        timer.unref?.();
                    }),
                ]);

                if (typeof processObject.exit === "function") {
                    processObject.exit(1);
                }
            }
        })();
        return shutdownPromise;
    };

    const onSigint = () => {
        void shutdown();
    };
    const onSigterm = () => {
        void shutdown();
    };

    processObject.once("SIGINT", onSigint);
    processObject.once("SIGTERM", onSigterm);

    return {
        shutdown,
        removeSignalHandlers: () => {
            processObject.removeListener("SIGINT", onSigint);
            processObject.removeListener("SIGTERM", onSigterm);
        },
    };
};
