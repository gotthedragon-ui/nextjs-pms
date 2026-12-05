import { requireApiUser } from "@/lib/auth";
import { handle, readJson } from "@/lib/http";
import { bookingJSON, createBooking, listBookings } from "@/lib/service";

/** GET /api/bookings?status=confirmed|checked_in|checked_out|cancelled|active&q=name/phone/room&from=&to= */
export function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  return handle(async () => {
    await requireApiUser(["manager", "reception"]);
    return (await listBookings({ status: q.get("status"), q: q.get("q"), from: q.get("from"), to: q.get("to") })).map(bookingJSON);
  });
}

/** POST /api/bookings { roomId, guestName, contact?, guests, checkIn, checkOut, rate?, source?, note? } */
export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireApiUser(["manager", "reception"]);
    return bookingJSON(await createBooking(await readJson(req), actor));
  }, 201);
}
