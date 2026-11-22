import "dotenv/config";
import { Worker } from "bullmq";
import Redis from "ioredis";
import { processNotificationJob } from "./notificationHandler.js";
import { installGracefulShutdown } from "./lifecycle.js";

const redisConnection = new Redis(process.env.REDIS_URL, {
    maxRetriesPerRequest: null
});

const worker = new Worker(
    "notification",
    (job) => processNotificationJob(job),
    {
        connection: redisConnection
    }
);

worker.on("completed", (job) => {
    console.info("Notification job completed", { jobId: job.id });
});

worker.on("failed", (job, err) => {
    console.error("Notification job failed", {
        jobId: job?.id,
        errorName: err?.name,
    });
});

worker.on("error", (error) => {
    console.error("Notification worker error", { errorName: error?.name });
});

console.log("Notification worker started");
installGracefulShutdown({ worker, redisConnection });