import { Router, type Response } from "express";
import { z } from "zod";
import { AppError } from "../errors/app-error.js";
import { env } from "../config/env.js";
import { validateRequest } from "../middleware/validate.js";
import {
    activeRefreshTokens,
    signAccessToken,
    signRefreshToken,
    verifyRefreshToken,
} from "../auth/tokens.js";
import type { AuthUser } from "../types/express.js";

export const authRouter = Router();

const LoginSchema = z.object({
    email: z.email(),
    password: z.string()
});

// Demo user (replaced with PostgreSQL + bcrypt/argon2 in production)
const DEMO_USER: AuthUser = {
    sub: "usr_anand_01",
    email: "anand@example.com",
    role: "architect",
};

function setRefreshCookie(res: Response, token: string): void {
    res.cookie("refreshToken", token, {
        httpOnly: true,
        secure: env.isProduction,
        sameSite: "strict",
        path: "/api/auth", // Scope cookie strictly to auth endpoints
        maxAge: 7 * 24 * 60 * 60 * 1000,
    });
}

authRouter.post("/login", validateRequest({ body: LoginSchema }), (req, res, next) => {
    const { email, password } = req.body as z.infer<typeof LoginSchema>;
    if (email !== DEMO_USER.email || password !== "secret123") {
        return next(new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password"));
    }

    const accessToken = signAccessToken(DEMO_USER);
    const refreshToken = signRefreshToken(DEMO_USER);
    setRefreshCookie(res, refreshToken);

    res.json({ accessToken, user: DEMO_USER });
});

authRouter.post("/refresh", (req, res, next) => {
    const token = req.cookies?.refreshToken as string | undefined;
    if (!token || !activeRefreshTokens.has(token)) {
        return next(new AppError(401, "REFRESH_INVALID", "Refresh token missing or revoked"));
    }

    try {
        verifyRefreshToken(token);
        // Rotate refresh token: revoke old, issue new
        activeRefreshTokens.delete(token);
        const newAccessToken = signAccessToken(DEMO_USER);
        const newRefreshToken = signRefreshToken(DEMO_USER);
        setRefreshCookie(res, newRefreshToken);

        res.json({ accessToken: newAccessToken });
    } catch {
        activeRefreshTokens.delete(token);
        next(new AppError(401, "REFRESH_EXPIRED", "Refresh token expired"));
    }
});

authRouter.post("/logout", (req, res) => {
    const token = req.cookies?.refreshToken as string | undefined;
    if (token) activeRefreshTokens.delete(token);
    res.clearCookie("refreshToken", { path: "/api/auth" });
    res.status(204).send();
});