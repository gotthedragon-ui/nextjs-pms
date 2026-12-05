import { ApiError } from "@/lib/errors";
import { handle } from "@/lib/http";
import { PUBLIC_SEARCH_LIMIT, checkRate, clientIp, recordHit } from "@/lib/rate-limit";
import { searchPublicAvailability } from "@/lib/service";

/** GET /api/public/availability?checkIn=YYYY-MM-DD&checkOut=YYYY-MM-DD — room types available for direct web booking. */
export function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  return handle(() => {
    const key = `public-search:${clientIp(req)}`;
    const rate = checkRate(key, PUBLIC_SEARCH_LIMIT.max, PUBLIC_SEARCH_LIMIT.windowMs);
    if (!rate.ok) throw new ApiError(429, "too_many_requests", "ค้นหาบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่");
    recordHit(key);
    return searchPublicAvailability({ checkIn: q.get("checkIn"), checkOut: q.get("checkOut") });
  });
}
