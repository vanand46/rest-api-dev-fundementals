export interface AuthUser {
    sub: string;
    email: string;
    role: "engineer" | "architect";
}

// Module Augmentation (Declaration Merging): merges optional `user` into
// @types/express's global Express.Request interface at compile time only.
declare global {
    namespace Express {
        interface Request {
            user?: AuthUser;
        }
    }
}