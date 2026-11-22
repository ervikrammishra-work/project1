import { createClient } from "redis";
import {
  readPositiveTimeout,
  withDeadline,
  RedisReadinessTimeoutError,
} from "./redisLifecycle.js";

let redisClient;
let initializationPromise;

const cacheProxy = {
  get: (...args) => redisClient?.get(...args),
  set: (...args) => redisClient?.set(...args),
  del: (...args) => redisClient?.del(...args),
  quit: () => closeRedisCache(),
  disconnect: () => closeRedisCache(),
};

export const initializeRedisCache = () => {
  if (redisClient?.isReady) return Promise.resolve(redisClient);
  if (initializationPromise) return initializationPromise;

  initializationPromise = (async () => {
    const client = createClient({ url: process.env.REDIS_URL });
    redisClient = client;
    client.on("error", (error) => {
      console.error("Redis cache connection error", { name: error?.name });
    });

    const timeoutMs = readPositiveTimeout("REDIS_STARTUP_TIMEOUT_MS", 10000);
    try {
      await withDeadline(
        () => client.connect(),
        timeoutMs,
        () => new RedisReadinessTimeoutError(),
      );
      return client;
    } catch (error) {
      console.error("Redis cache startup failed", { name: error?.name });
      try {
        await client.disconnect();
      } catch {
        // Preserve the original startup error.
      }
      redisClient = null;
      initializationPromise = null;
      throw error;
    }
  })();

  return initializationPromise;
};

export const closeRedisCache = async () => {
  if (!redisClient) return;
  try {
    if (redisClient.isReady) await redisClient.quit();
    else await redisClient.disconnect();
  } catch {
    try {
      await redisClient.disconnect();
    } catch {
      // Resource cleanup must not replace the primary shutdown/startup error.
    }
  } finally {
    redisClient = null;
    initializationPromise = null;
  }
};

export default cacheProxy;