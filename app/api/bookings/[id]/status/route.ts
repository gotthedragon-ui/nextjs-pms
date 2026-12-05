import { requireApiUser } from "@/lib/auth";
import { ApiError } from "@/lib/errors";
import { handle, parseId, readJson, type IdParams } from "@/lib/http";
import { isBookingStatus, todayInBangkok } from "@/lib/logic";
import { bookingJSON, changeBookingStatus } from "@/lib/service";

/** POST /api/bookings/:id/status { status: "checked_in" | "checked_out" | "cancelled" } */
export async function POST(req: Request, { params }: IdParams) {
  return handle(async () => {
    const actor = await requireApiUser(["manager", "reception"]);
    const id = parseId((await params).id);
    const { status } = await readJson(req);
    if (!isBookingStatus(status)) {
      throw new ApiError(400, "validation_error", "สถานะไม่ถูกต้อง", { fields: { status: "ต้องเป็น checked_in, checked_out หรือ cancelled" } });
    }
    return bookingJSON(await changeBookingStatus(id, status, todayInBangkok(), actor));
  });
}
