import crypto from "node:crypto";
import { Router } from "express";
import { AppError } from "../errors/app-error.js";
import { sendValidated, validateRequest } from "../middleware/validate.js";
import {
    CreateTaskBodySchema,
    TaskParamsSchema,
    TaskResponseSchema,
    type CreateTaskBody,
    type TaskResponse,
} from "../schemas/task.schema.js";

export const tasksRouter = Router();

const tasks = new Map<string, TaskResponse & { internalSecret: string }>();

tasksRouter.post(
    "/",
    validateRequest({ body: CreateTaskBodySchema }),
    (req, res) => {
        const body = req.body as CreateTaskBody;
        const record = {
            id: crypto.randomUUID(),
            title: body.title,
            priority: body.priority,
            createdAt: new Date().toISOString(),
            internalSecret: "do-not-leak-this", // Stripped automatically by TaskResponseSchema
        };

        tasks.set(record.id, record);
        sendValidated(res, TaskResponseSchema, record, 201);
    }
);

tasksRouter.get(
    "/:id",
    validateRequest({ params: TaskParamsSchema }),
    (req, res, next) => {
        const task = tasks.get(req.params.id as string);
        if (!task) {
            return next(new AppError(404, "TASK_NOT_FOUND", "Task not found"));
        }
        sendValidated(res, TaskResponseSchema, task, 200);
    }
);