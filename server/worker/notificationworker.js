import "dotenv/config";
import { Worker } from "bullmq";
import Redis from "ioredis";

const redisConnection = new Redis(process.env.REDIS_URL, {
    maxRetriesPerRequest: null
});

const worker = new Worker(
    "notification",
    async (job) => {
        console.log("Processing job:", job.name);
        console.log("Job data:", job.data);

        // For now, just simulate notification processing
        console.log(
            `Sending notification to user ${job.data.receiverId}`
        );
    },
    {
        connection: redisConnection
    }
);

worker.on("completed", (job) => {
    console.log(`Job ${job.id} completed`);
});

worker.on("failed", (job, err) => {
    console.log(`Job ${job?.id} failed:`, err.message);
});

console.log("Notification worker started");