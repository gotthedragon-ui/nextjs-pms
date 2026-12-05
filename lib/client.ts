// Browser-side helper for calling the REST API. Every page writes data only through these endpoints.
import type { FieldErrors } from "./logic";

export class ClientError extends Error {
  status: number;
  fields?: FieldErrors;
  constructor(status: number, message: string, fields?: FieldErrors) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export async function api<T = unknown>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body instanceof FormData || body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ClientError(0, "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาตรวจอินเทอร์เน็ต/เครือข่ายแล้วลองใหม่");
  }
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ClientError(res.status, json?.error?.message ?? `เกิดข้อผิดพลาด (${res.status})`, json?.error?.fields);
  }
  return json?.data as T;
}

/**
 * For background polling: when the session has ended (cookie expired, password changed on another device,
 * account removed) send the user to the login page instead of silently showing stale data.
 * Returns true if it redirected.
 */
export function redirectToLoginIfSignedOut(e: unknown): boolean {
  if (!(e instanceof ClientError) || e.status !== 401) return false;
  const here = window.location.pathname + window.location.search;
  window.location.assign(`/login?next=${encodeURIComponent(here)}`);
  return true;
}

/** Adds ?msg=…&room=… for the Flash banner, dropping any previous message. */
export function withFlash(href: string, msg: string, room?: string) {
  const [path, query = ""] = href.split("?");
  const sp = new URLSearchParams(query);
  for (const k of ["msg", "room", "error"]) sp.delete(k);
  sp.set("msg", msg);
  if (room) sp.set("room", room);
  return `${path}?${sp}`;
}
