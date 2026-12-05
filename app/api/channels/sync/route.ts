import { requireApiUser } from "@/lib/auth";
import { handle, readJson } from "@/lib/http";
import { syncChannel } from "@/lib/service";

/** POST /api/channels/sync — sync an OTA reservation or iCal (.ics) feed from Agoda / Booking.com. */
export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireApiUser(["manager", "reception"]);
    return syncChannel(await readJson(req), actor);
  });
}
