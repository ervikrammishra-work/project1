import { Worker } from "bullmq";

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
        connection: {
            host: "localhost",
            port: 6379
        }
    }
);

worker.on("completed", (job) => {
    console.log(`Job ${job.id} completed`);
});

worker.on("failed", (job, err) => {
    console.log(`Job ${job?.id} failed:`, err.message);
});

console.log("Notification worker started");