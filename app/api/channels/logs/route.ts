import { requireApiUser } from "@/lib/auth";
import { handle } from "@/lib/http";
import { listChannelSyncLogs } from "@/lib/service";

/** GET /api/channels/logs — recent Agoda / Booking.com sync logs and conflict alerts. */
export function GET() {
  return handle(async () => {
    await requireApiUser(["manager", "reception"]);
    return listChannelSyncLogs();
  });
}
