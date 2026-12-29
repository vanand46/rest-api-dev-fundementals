import { Router, type Response } from "express";
import { StreamEventSchema, type StreamEvent } from "../schemas/stream.schema.js";

export const streamRouter = Router();

function writeSseEvent(res: Response, eventName: string, data: StreamEvent): void {
    const parsed = StreamEventSchema.parse(data);
    res.write(`event: ${eventName}\n`);
    res.write(`data: ${JSON.stringify(parsed)}\n\n`); // Double newline ends the event
}

streamRouter.get("/", (req, res) => {
    // 1. Required SSE headers
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader("X-Accel-Buffering", "no") // Stop Nginx/ALB from buffering chunks
    res.flushHeaders(); // Send headers immediately to open the stream

    // 2. AbortController for cancelling timers, DB cursors, or LLM API calls
    const controller = new AbortController();
    let count = 0;

    // 3. Send initial event right away
    writeSseEvent(res, "status", {
        id: count++,
        type: "status",
        message: "Stream connected",
        timestamp: new Date().toISOString(),
    });

    // 4. Push a typed event every 2 seconds
    const interval = setInterval(() => {
        if (controller.signal.aborted) return;

        writeSseEvent(res, "tick", {
            id: count++,
            type: "tick",
            message: `Live update #${count - 1}`,
            timestamp: new Date().toISOString(),
        });
    }, 2000);

    // 5. Stop timer and abort upstream work if client disconnects
    controller.signal.addEventListener("abort", () => {
        clearInterval(interval);
        res.end();
        console.log("[SSE] Client disconnected, stream aborted and cleaned up");
    });

    req.on("close", () => {
        if (!controller.signal.aborted) {
            controller.abort();
        }
    });


});