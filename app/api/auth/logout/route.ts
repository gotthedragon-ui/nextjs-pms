import { NextResponse } from "next/server";
import { SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth";

/** POST /api/auth/logout — clears the staff session cookie. */
export async function POST(req: Request) {
  const res = NextResponse.json({ data: { ok: true } }, { status: 200 });
  res.cookies.set(SESSION_COOKIE, "", sessionCookieOptions(req, 0));
  return res;
}
