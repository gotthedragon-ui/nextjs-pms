import { ApiError } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { PUBLIC_BOOKING_LIMIT, PUBLIC_BOOKING_TOTAL_LIMIT, clientIp, releaseHit, reserveHit } from "@/lib/rate-limit";
import { bookingJSON, createPublicBooking } from "@/lib/service";

const TOTAL_KEY = "public-book:all";

/**
 * POST /api/public/bookings { roomType, guestName, contact, guests, checkIn, checkOut, note?, website? }
 * Open to anyone, so: 3 successful bookings per IP per hour, and a hidden "website" field that only bots fill.
 * The slots are reserved before the booking is saved (so parallel requests cannot slip past the limit)
 * and given back if nothing was booked (only real bookings count).
 */
export async function POST(req: Request) {
  return handle(async () => {
    const key = `public-book:${clientIp(req)}`;
    const byAddress = reserveHit(key, PUBLIC_BOOKING_LIMIT.max, PUBLIC_BOOKING_LIMIT.windowMs);
    if (!byAddress.ok) {
      throw new ApiError(
        429,
        "too_many_bookings",
        `จองผ่านเว็บได้สูงสุด ${PUBLIC_BOOKING_LIMIT.max} ครั้งต่อชั่วโมง กรุณาลองใหม่ในอีก ${Math.ceil(byAddress.retryAfterSec / 60)} นาที หรือโทรหาโรงแรม`,
      );
    }
    const overall = reserveHit(TOTAL_KEY, PUBLIC_BOOKING_TOTAL_LIMIT.max, PUBLIC_BOOKING_TOTAL_LIMIT.windowMs);
    if (!overall.ok) {
      releaseHit(key, byAddress.at!);
      throw new ApiError(429, "too_many_bookings", "ระบบจองผ่านเว็บไม่ว่างชั่วคราว กรุณาโทรจองกับโรงแรมโดยตรง");
    }
    const release = () => {
      releaseHit(key, byAddress.at!);
      releaseHit(TOTAL_KEY, overall.at!);
    };

    try {
      const body = await readJson(req);
      if (typeof body.website === "string" && body.website.trim() !== "") {
        // Honeypot filled → a bot. Answer like a success so it does not learn to adapt, but save nothing.
        release();
        return { id: 0, status: "confirmed" };
      }
      return bookingJSON(await createPublicBooking(body));
    } catch (e) {
      release();
      throw e;
    }
  }, 201);
}
