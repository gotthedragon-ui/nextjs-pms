import { NextResponse } from "next/server";
import { getRoomICalFeedByToken } from "@/lib/service";

/**
 * GET /api/ical/:token — the link given to Agoda / Booking.com.
 * Anyone with the link can read it, so it carries no guest data ("Not available" only),
 * and an unknown token is a plain 404 that does not say whether the room exists.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const token = (await params).token.replace(/\.ics$/i, "");
    const feed = await getRoomICalFeedByToken(token);
    if (!feed) return new NextResponse("Not found", { status: 404 });
    return new NextResponse(feed.ics, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `inline; filename="room-${feed.room.number}.ics"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    console.error("[api] failed to generate public iCal feed", e);
    return new NextResponse("Calendar temporarily unavailable", { status: 500 });
  }
}
