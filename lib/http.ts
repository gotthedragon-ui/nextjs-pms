import { NextResponse } from "next/server";
import { ApiError } from "./errors.ts";

/** Wraps a route handler: ApiError → its status + JSON body; anything else → 500 without leaking internals. */
export async function handle(fn: () => unknown | Promise<unknown>, okStatus = 200) {
  try {
    const data = await fn();
    if (okStatus === 204) return new NextResponse(null, { status: 204 });
    return NextResponse.json({ data }, { status: okStatus });
  } catch (e) {
    if (e instanceof ApiError) {
      return NextResponse.json(
        { error: { code: e.code, message: e.message, fields: e.fields, details: e.details } },
        { status: e.status },
      );
    }
    console.error("[api] unexpected error", e);
    return NextResponse.json(
      { error: { code: "internal_error", message: "เกิดข้อผิดพลาดในระบบ กรุณาลองใหม่" } },
      { status: 500 },
    );
  }
}

/** Parses a JSON object body; anything else is a 400, never a crash. */
export async function readJson(req: Request): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new ApiError(400, "invalid_json", "รูปแบบข้อมูลไม่ถูกต้อง (ต้องเป็น JSON)");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ApiError(400, "invalid_json", "รูปแบบข้อมูลไม่ถูกต้อง (ต้องเป็น JSON object)");
  }
  return body as Record<string, unknown>;
}

export function parseId(raw: string): number {
  if (!/^\d+$/.test(raw)) throw new ApiError(404, "not_found", "ไม่พบข้อมูลนี้");
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) throw new ApiError(404, "not_found", "ไม่พบข้อมูลนี้");
  return id;
}

export type IdParams = { params: Promise<{ id: string }> };
