export const installGracefulShutdown = ({
    worker,
    redisConnection,
    processObject = process,
    logger = console,
}) => {
    let shutdownPromise;

    const shutdown = () => {
        if (shutdownPromise) return shutdownPromise;
        shutdownPromise = (async () => {
            let failed = false;
            try {
                await worker.close();
            } catch (error) {
                failed = true;
                logger.error("Notification worker shutdown failed", { name: error?.name });
            }
            try {
                await redisConnection.quit();
            } catch (error) {
                failed = true;
                logger.error("Notification Redis shutdown failed", { name: error?.name });
            }
            if (failed) processObject.exitCode = 1;
        })();
        return shutdownPromise;
    };

    const onSignal = () => {
        void shutdown();
    };
    processObject.once("SIGINT", onSignal);
    processObject.once("SIGTERM", onSignal);

    return {
        shutdown,
        removeSignalHandlers: () => {
            processObject.removeListener("SIGINT", onSignal);
            processObject.removeListener("SIGTERM", onSignal);
        },
    };
};
