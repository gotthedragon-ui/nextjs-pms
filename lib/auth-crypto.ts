// Pure Node.js crypto utilities for staff password hashing (scrypt) and signed HMAC-SHA256 session tokens.
// Zero Next.js imports so lib/db.ts, lib/service.ts, and `node --test` can import this directly.

import crypto from "node:crypto";
import { isStaffRole, type SessionUser, type StaffRole } from "./logic.ts";

export const SESSION_COOKIE = "pms_session";
export const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 7; // 7 days

export const MIN_SECRET_LENGTH = 32;
const secretHolder = globalThis as unknown as { __pmsDevSecret?: string };

/**
 * Production: PMS_AUTH_SECRET is required (≥ 32 chars) — there is deliberately no fallback in the code,
 * because anything written here is public once the repo is on GitHub and would let anyone forge a manager cookie.
 * Dev/test: a random secret per process (survives hot reload; restarting the server means logging in again).
 */
export function getSecret(): string {
  const fromEnv = process.env.PMS_AUTH_SECRET?.trim();
  if (fromEnv && fromEnv.length >= MIN_SECRET_LENGTH) return fromEnv;
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      `PMS_AUTH_SECRET ต้องตั้งค่าและยาวอย่างน้อย ${MIN_SECRET_LENGTH} ตัวอักษรในโหมด production ` +
        `(สร้างด้วย: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")`,
    );
  }
  return (secretHolder.__pmsDevSecret ??= crypto.randomBytes(32).toString("hex"));
}

/** 64 hex chars of randomness — for iCal feed links and generated passwords. */
export function randomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("hex");
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const key = crypto.scryptSync(password, salt, 32).toString("hex");
  return `scrypt:${salt}:${key}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 32);
    const expected = Buffer.from(expectedHex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

interface SessionPayload {
  id: number;
  username: string;
  displayName: string;
  role: StaffRole;
  mcp?: boolean;
  sv?: number;
  exp: number;
}

export function createSessionToken(user: SessionUser, nowMs = Date.now()): string {
  const payload: SessionPayload = {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    ...(user.mustChangePassword ? { mcp: true } : {}),
    ...(user.sessionVersion !== undefined ? { sv: user.sessionVersion } : {}),
    exp: Math.floor(nowMs / 1000) + SESSION_MAX_AGE_SEC,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null, nowMs = Date.now()): SessionUser | null {
  if (!token || typeof token !== "string") return null;
  const dot = token.indexOf(".");
  if (dot <= 0 || dot === token.length - 1) return null;
  const encoded = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expectedSig = crypto.createHmac("sha256", getSecret()).update(encoded).digest("base64url");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as Partial<SessionPayload>;
    if (
      typeof parsed.id !== "number" ||
      !Number.isInteger(parsed.id) ||
      typeof parsed.username !== "string" ||
      typeof parsed.displayName !== "string" ||
      !isStaffRole(parsed.role) ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }
    if (parsed.exp <= Math.floor(nowMs / 1000)) return null;
    return {
      id: parsed.id,
      username: parsed.username,
      displayName: parsed.displayName,
      role: parsed.role,
      ...(parsed.mcp === true ? { mustChangePassword: true } : {}),
      ...(Number.isInteger(parsed.sv) ? { sessionVersion: parsed.sv } : {}),
    };
  } catch {
    return null;
  }
}

export const DEFAULT_STAFF_ACCOUNTS: readonly {
  username: string;
  displayName: string;
  role: StaffRole;
  defaultPassword: string;
}[] = [
  { username: "manager", displayName: "ผู้จัดการโรงแรม", role: "manager", defaultPassword: "1234" },
  { username: "frontdesk", displayName: "พนักงานต้อนรับ", role: "reception", defaultPassword: "1234" },
  { username: "housekeeping", displayName: "หัวหน้าแม่บ้าน", role: "housekeeping", defaultPassword: "1234" },
];
