import { z } from "zod";

export const StreamEventSchema = z.object({
    id: z.number().int().nonnegative(),
    type: z.enum(["tick", "status"]),
    message: z.string(),
    timestamp: z.iso.datetime()
});

export type StreamEvent = z.infer<typeof StreamEventSchema>;