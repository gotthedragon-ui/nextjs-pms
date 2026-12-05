import { requireApiUser } from "@/lib/auth";
import { handle } from "@/lib/http";
import { getHousekeepingLiveData, getHousekeepingSummary } from "@/lib/service";

/** GET /api/housekeeping/live — real-time housekeeping board & sidebar dirty badge count. */
export function GET(req: Request) {
  const summary = new URL(req.url).searchParams.get("summary") === "1";
  return handle(async () => {
    await requireApiUser(["manager", "reception", "housekeeping"]);
    return summary ? getHousekeepingSummary() : getHousekeepingLiveData();
  });
}
