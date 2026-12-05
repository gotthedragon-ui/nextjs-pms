import { requireApiUser } from "@/lib/auth";
import { handle, parseId, readJson, type IdParams } from "@/lib/http";
import { bookingJSON, getBooking, updateBooking } from "@/lib/service";

export async function GET(_req: Request, { params }: IdParams) {
  return handle(async () => {
    await requireApiUser(["manager", "reception"]);
    return bookingJSON(await getBooking(parseId((await params).id)));
  });
}

/** PATCH /api/bookings/:id — any booking field; fields not sent stay as they are. */
export async function PATCH(req: Request, { params }: IdParams) {
  return handle(async () => {
    const actor = await requireApiUser(["manager", "reception"]);
    return bookingJSON(await updateBooking(parseId((await params).id), await readJson(req), actor));
  });
}
