import { NextResponse } from "next/server";
import { SESSION_COOKIE, createSessionToken, requireApiUser, sessionCookieOptions } from "@/lib/auth";
import { ApiError } from "@/lib/errors";
import { readJson } from "@/lib/http";
import { PASSWORD_CHANGE_LIMIT, checkRate, recordHit, resetHits } from "@/lib/rate-limit";
import { changeOwnPassword } from "@/lib/service";

/** POST /api/auth/password { currentPassword, newPassword } — re-issues the session cookie without the change-password flag. */
export async function POST(req: Request) {
  try {
    const user = await requireApiUser(undefined, { allowPasswordChangePending: true });
    const key = `password-change:${user.id}`;
    if (!checkRate(key, PASSWORD_CHANGE_LIMIT.max, PASSWORD_CHANGE_LIMIT.windowMs).ok) {
      throw new ApiError(429, "too_many_attempts", "ใส่รหัสผ่านปัจจุบันผิดหลายครั้งเกินไป กรุณาลองใหม่ในอีก 15 นาที");
    }
    const body = await readJson(req);
    let updated;
    try {
      updated = await changeOwnPassword(user, body.currentPassword, body.newPassword);
    } catch (e) {
      if (e instanceof ApiError && e.fields?.currentPassword === "รหัสผ่านปัจจุบันไม่ถูกต้อง") recordHit(key);
      throw e;
    }
    resetHits(key);
    const res = NextResponse.json({ data: updated }, { status: 200 });
    res.cookies.set(SESSION_COOKIE, createSessionToken(updated), sessionCookieOptions(req));
    return res;
  } catch (e) {
    if (e instanceof ApiError) {
      return NextResponse.json(
        { error: { code: e.code, message: e.message, fields: e.fields, details: e.details } },
        { status: e.status },
      );
    }
    console.error("[api] password change error", e);
    return NextResponse.json(
      { error: { code: "internal_error", message: "เกิดข้อผิดพลาดในระบบ กรุณาลองใหม่" } },
      { status: 500 },
    );
  }
}
