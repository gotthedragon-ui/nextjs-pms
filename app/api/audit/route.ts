import { requireApiUser } from "@/lib/auth";
import { handle } from "@/lib/http";
import { listAuditLogs } from "@/lib/service";

/** GET /api/audit?entityType=&entityId=&q=&limit= — manager audit trail. */
export function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const rawId = sp.get("entityId");
  const entityId = rawId && /^\d+$/.test(rawId) ? Number(rawId) : null;
  const rawLimit = sp.get("limit");
  const limit = rawLimit && /^\d+$/.test(rawLimit) ? Number(rawLimit) : 100;
  return handle(async () => {
    await requireApiUser(["manager"]);
    return listAuditLogs({
      entityType: sp.get("entityType"),
      entityId,
      q: sp.get("q"),
      limit,
    });
  });
}
