import { Redis } from "ioredis";
import { env } from "../config/env.js";

export const redis = new Redis(env.redisUrl, {
    enableOfflineQueue: false, // Fail immediately when disconnected (no hanging!)
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
});

export async function checkRedis(): Promise<void> {
    await redis.ping();
}