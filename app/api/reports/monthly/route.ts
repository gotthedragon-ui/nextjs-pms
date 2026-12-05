import { requireApiUser } from "@/lib/auth";
import { handle } from "@/lib/http";
import { todayInBangkok } from "@/lib/logic";
import { getMonthlyReport } from "@/lib/service";

/** GET /api/reports/monthly?month=YYYY-MM — occupancy, revenue, ADR, by source & room type. */
export function GET(req: Request) {
  const month = new URL(req.url).searchParams.get("month") ?? todayInBangkok().slice(0, 7);
  return handle(async () => {
    await requireApiUser(["manager"]);
    return getMonthlyReport(month);
  });
}
