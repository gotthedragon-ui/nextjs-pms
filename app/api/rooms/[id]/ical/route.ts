import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { ApiError } from "@/lib/errors";
import { parseId, type IdParams } from "@/lib/http";
import { getRoomICalFeed } from "@/lib/service";

/**
 * GET /api/rooms/:id/ical — staff download of a room's calendar WITH guest names (login required).
 * The link for Agoda / Booking.com is the anonymous /api/ical/:token instead.
 */
export async function GET(_req: Request, { params }: IdParams) {
  try {
    await requireApiUser(["manager", "reception"]);
    const id = parseId((await params).id);
    const { room, ics } = await getRoomICalFeed(id);
    return new NextResponse(ics, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `inline; filename="room-${room.number}.ics"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof ApiError) {
      return NextResponse.json({ error: { code: e.code, message: e.message } }, { status: e.status });
    }
    console.error("[api] failed to generate iCal feed", e);
    return NextResponse.json(
      { error: { code: "internal_error", message: "ไม่สามารถสร้างปฏิทิน iCal ได้ กรุณาลองใหม่" } },
      { status: 500 },
    );
  }
}
