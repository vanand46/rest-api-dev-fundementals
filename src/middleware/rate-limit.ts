import rateLimit from "express-rate-limit";
import { AppError } from "../errors/app-error.js";

function createLimiter(max: number, windowMs: number, message: string) {
    return rateLimit({
        windowMs,
        limit: max,
        standardHeaders: true, // Sends standard RateLimit-* headers
        legacyHeaders: false, // Disables legacy X-RateLimit-* headers
        handler: (_req, _res, next) => {
            next(new AppError(429, "RATE_LIMIT_EXCEEDED", message));
        }
    });
}

// General API limit: 100 requests per 15 minutes
export const apiLimiter = createLimiter(
    100,
    15 * 60 * 1000,
    "Too many requests, please try again later"
);

// Strict Auth limit: 5 requests per 1 minute (protects login/refresh from brute force)
export const authLimiter = createLimiter(
    5,
    60 * 1000,
    "Too many authentication attempts, please try again after a minute"
);

/*
 * Standard RateLimit response headers:
 * - RateLimit-Limit:     Total requests allowed in the current window (e.g. 5)
 * - RateLimit-Remaining: Requests left before 429 is returned (e.g. 3)
 * - RateLimit-Reset:     Seconds until the window resets to full quota (e.g. 42)
 *
 * Production notes:
 * - TODO: Implement Redis-based rate limiting later (rate-limit-redis / Lua
 *   sliding window) so counters are shared across multiple server instances.
 * - Shared store: Default counter lives in Node.js memory (1 server only).
 * - Reverse proxy IP: Behind Nginx / ALB / Cloudflare, set app.set("trust proxy", 1)
 *   so rate limiting uses the real client IP instead of the proxy IP.
 * - Shared NAT / office Wi-Fi: Use keyGenerator by user ID (req.user.sub) for
 *   authenticated routes and IP + email for /api/auth/login.
 * - Window algorithm: Uses a fixed window by default; for true sliding window
 *   in production, use a Redis sorted set or Lua script.
 */