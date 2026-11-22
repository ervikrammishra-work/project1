export const processNotificationJob = async (job, logger = console) => {
    logger.info("Processing notification job", {
        jobId: job.id,
        name: job.name,
    });
};
