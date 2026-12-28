// Auth guard middleware
import type { NextFunction, Request, Response } from "express";
import { AppError } from "../errors/app-error.js";
import { verifyAccessToken } from "../auth/tokens.js";

export function requireAuth(
    req: Request,
    _res: Response,
    next: NextFunction
): void {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) {
        return next(
            new AppError(401, "UNAUTHORIZED", "Missing or malformed Bearer Token")
        );
    }

    const token = header.slice(7);
    try {
        req.user = verifyAccessToken(token);
        next();
    } catch {
        next(new AppError(401, "TOKEN_INVALID", "Access token is invalid or expired"));
    }
}