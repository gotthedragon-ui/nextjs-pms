import { requireApiUser } from "@/lib/auth";
import { handle } from "@/lib/http";
import { searchAvailable } from "@/lib/service";

/** GET /api/rooms/available?checkIn=YYYY-MM-DD&checkOut=YYYY-MM-DD&type=Deluxe&excludeBookingId= */
export function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  return handle(async () => {
    await requireApiUser(["manager", "reception"]);
    return searchAvailable({
      checkIn: q.get("checkIn"),
      checkOut: q.get("checkOut"),
      type: q.get("type"),
      excludeBookingId: q.get("excludeBookingId"),
    });
  });
}
