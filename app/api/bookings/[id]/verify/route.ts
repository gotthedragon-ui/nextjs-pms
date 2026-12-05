import { requireApiUser } from "@/lib/auth";
import { handle, parseId, type IdParams } from "@/lib/http";
import { bookingJSON, verifyWebBooking } from "@/lib/service";

/** POST /api/bookings/:id/verify — staff phoned the guest of a web booking and it is genuine. */
export async function POST(_req: Request, { params }: IdParams) {
  return handle(async () => {
    const actor = await requireApiUser(["manager", "reception"]);
    return bookingJSON(await verifyWebBooking(parseId((await params).id), actor));
  });
}
