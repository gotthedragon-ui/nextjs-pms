import { getSessionUser } from "@/lib/auth";
import { handle } from "@/lib/http";

/** GET /api/auth/me — returns the current logged-in staff user or null. */
export function GET() {
  return handle(() => getSessionUser());
}
