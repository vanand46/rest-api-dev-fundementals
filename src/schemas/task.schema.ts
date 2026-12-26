import { z } from "zod";

export const CreateTaskBodySchema = z.object({
    title: z.string().trim().min(3, "Title must be at least 3 chars").max(120),
    priority: z.enum(["low", "medium", "high"]).default("medium"),
});

export const TaskParamsSchema = z.object({
    id: z.string().uuid("Task ID must be a valid UUID"),
});

export const TaskResponseSchema = z.object({
    id: z.string().uuid(),
    title: z.string(),
    priority: z.enum(["low", "medium", "high"]),
    createdAt: z.string().datetime(),
});

export type CreateTaskBody = z.infer<typeof CreateTaskBodySchema>;
export type TaskResponse = z.infer<typeof TaskResponseSchema>;