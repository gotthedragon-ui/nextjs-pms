import { NextResponse } from "next/server";
import { SESSION_COOKIE, createSessionToken, sessionCookieOptions } from "@/lib/auth";
import { ApiError } from "@/lib/errors";
import { readJson } from "@/lib/http";
import { LOGIN_LIMIT, LOGIN_USER_LIMIT, checkRate, clientIp, recordHit, resetHits } from "@/lib/rate-limit";
import { authenticateStaff } from "@/lib/service";

function errorResponse(e: ApiError, headers?: Record<string, string>) {
  return NextResponse.json(
    { error: { code: e.code, message: e.message, fields: e.fields, details: e.details } },
    { status: e.status, headers },
  );
}

/**
 * POST /api/auth/login { username, password }
 * 5 wrong attempts per username + address in 15 minutes, or 20 for the username from all addresses together,
 * locks that username for the rest of the window.
 */
export async function POST(req: Request) {
  try {
    const body = await readJson(req);
    const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
    const key = `login:${username}:${clientIp(req)}`;
    const userKey = `login-user:${username}`;

    const byAddress = checkRate(key, LOGIN_LIMIT.max, LOGIN_LIMIT.windowMs);
    const byUser = checkRate(userKey, LOGIN_USER_LIMIT.max, LOGIN_USER_LIMIT.windowMs);
    const rate = !byAddress.ok ? byAddress : byUser;
    if (!rate.ok) {
      const minutes = Math.ceil(rate.retryAfterSec / 60);
      return errorResponse(
        new ApiError(429, "too_many_attempts", `ใส่รหัสผ่านผิดหลายครั้งเกินไป กรุณาลองใหม่ในอีก ${minutes} นาที`),
        { "Retry-After": String(rate.retryAfterSec) },
      );
    }

    let user;
    try {
      user = await authenticateStaff(body.username, body.password);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        recordHit(key);
        recordHit(userKey);
      }
      throw e;
    }
    resetHits(key);

    const res = NextResponse.json({ data: user }, { status: 200 });
    res.cookies.set(SESSION_COOKIE, createSessionToken(user), sessionCookieOptions(req));
    return res;
  } catch (e) {
    if (e instanceof ApiError) return errorResponse(e);
    console.error("[api] login error", e);
    return NextResponse.json(
      { error: { code: "internal_error", message: "เกิดข้อผิดพลาดในระบบ กรุณาลองใหม่" } },
      { status: 500 },
    );
  }
}
