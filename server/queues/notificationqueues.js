import { Queue } from "bullmq";
import Redis from "ioredis";

const notificationQueue = new Queue("notification", {
    connection: new Redis(process.env.REDIS_URL)
});

export default notificationQueue;