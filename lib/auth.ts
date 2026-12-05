// Server-side Next.js authentication & role-based access helpers.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ApiError } from "./errors";
import { homePathForRole, type SessionUser, type StaffRole } from "./logic";
import { SESSION_COOKIE, SESSION_MAX_AGE_SEC, createSessionToken, verifySessionToken } from "./auth-crypto";
import { resolveSessionUser } from "./service";

export { SESSION_COOKIE, SESSION_MAX_AGE_SEC, createSessionToken, verifySessionToken };

/** Valid signature AND still current in the database (see resolveSessionUser). */
export async function getSessionUser(): Promise<SessionUser | null> {
  let tokenUser: SessionUser | null;
  try {
    const jar = await cookies();
    tokenUser = verifySessionToken(jar.get(SESSION_COOKIE)?.value);
  } catch {
    return null;
  }
  if (!tokenUser) return null;
  try {
    return await resolveSessionUser(tokenUser);
  } catch (e) {
    console.error("[auth] could not check the session against the database", e);
    return null;
  }
}

export function isHttpsRequest(req: Request): boolean {
  const proto = req.headers.get("x-forwarded-proto");
  if (proto) return proto.split(",")[0].trim() === "https";
  return req.url.startsWith("https://");
}

export function sessionCookieOptions(req: Request, maxAge = SESSION_MAX_AGE_SEC) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isHttpsRequest(req),
    path: "/",
    maxAge,
  };
}

export const CHANGE_PASSWORD_PATH = "/account/password";

/** Protects a Server Component page; redirects to /login or role's home page when unauthorized. */
export async function requirePageUser(allowedRoles?: readonly StaffRole[], nextPath?: string): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) {
    const qs = nextPath && nextPath !== "/" ? `?next=${encodeURIComponent(nextPath)}` : "";
    redirect(`/login${qs}`);
  }
  if (user.mustChangePassword && nextPath !== CHANGE_PASSWORD_PATH) {
    redirect(CHANGE_PASSWORD_PATH);
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    const home = homePathForRole(user.role);
    redirect(`${home}?error=forbidden`);
  }
  return user;
}

/** Protects a REST API route; throws 401 or 403 ApiError handled by lib/http.ts. */
export async function requireApiUser(
  allowedRoles?: readonly StaffRole[],
  opts: { allowPasswordChangePending?: boolean } = {},
): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) {
    throw new ApiError(401, "unauthorized", "กรุณาเข้าสู่ระบบพนักงานก่อนทำรายการ");
  }
  if (user.mustChangePassword && !opts.allowPasswordChangePending) {
    throw new ApiError(403, "password_change_required", "กรุณาเปลี่ยนรหัสผ่านเริ่มต้นก่อนใช้งานระบบ");
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    throw new ApiError(403, "forbidden", "บัญชีของคุณไม่มีสิทธิ์เข้าถึงหรือทำรายการนี้");
  }
  return user;
}
