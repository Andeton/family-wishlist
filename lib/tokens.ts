import { createHash, randomBytes } from "node:crypto";

// Одноразовые и гостевые токены: в базе лежит только sha256, сам токен виден один раз.
export const newToken = () => randomBytes(24).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest();
