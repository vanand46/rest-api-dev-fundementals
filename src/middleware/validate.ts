import type { NextFunction, Request, Response } from "express";
import type { ZodType } from "zod";
import { AppError } from "../errors/app-error.js";

interface RequestSchemas {
    body?: ZodType;
    query?: ZodType;
    params?: ZodType;
}

export function validateRequest(schemas: RequestSchemas) {
    return (req: Request, _res: Response, next: NextFunction): void => {
        try {
            if (schemas.body) {
                req.body = schemas.body.parse(req.body);
            }
            if (schemas.query) {
                req.query = schemas.query.parse(req.query) as Request["query"];
            }
            if (schemas.params) {
                req.params = schemas.params.parse(req.params) as Request["params"];
            }
            next();
        } catch (err) {
            next(err);
        }
    }
}

export function sendValidated<T>(
    res: Response,
    schema: ZodType,
    data: T,
    statusCode = 200
): void {
    const parsed = schema.safeParse(data);
    if (!parsed.success) {
        console.error("[RESPONSE_CONTRACT_DRIFT]", parsed.error.issues);
        throw new AppError(
            500,
            "RESPONSE_VALIDATION_ERROR",
            "Internal response contract violation"
        );
    }
    res.status(statusCode).json(parsed.data);
}