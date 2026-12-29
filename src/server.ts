import express from "express";
import cookieParser from "cookie-parser";
import { env } from "./config/env.js";
import { AppError } from "./errors/app-error.js";
import { errorHandler } from "./middleware/error-handler.js";
import { tasksRouter } from "./routes/tasks.js";
import { authRouter } from "./routes/auth.js";
import { streamRouter } from "./routes/stream.js";
import { requireAuth } from "./middleware/require-auth.js";
import { apiLimiter, authLimiter } from "./middleware/rate-limit.js";
import { checkRedis } from "./db/redis.js";
import { checkPostgres } from "./db/postgress.js";

const app = express();
app.use(express.json());
app.use(cookieParser());

app.get("/api/health", async (_req, res, next) => {
  try {
    await Promise.all([checkPostgres(), checkRedis()]);
    res.json({
      status: "ok",
      postgres: "up",
      redis: "up",
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    next(err);
  }

});

app.get("/api/test-error", (_req, _res, next) => {
  next(new AppError(404, "RESOURCE_NOT_FOUND", "Requested item does not exist"));
});


app.use("/api/auth", authLimiter, authRouter);
app.use("/api/tasks", apiLimiter, requireAuth, tasksRouter);

app.use("/api/stream", apiLimiter, requireAuth, streamRouter);

app.use(errorHandler);

app.listen(env.port, () => {
  console.log(`Server running on http://localhost:${env.port}`);
});