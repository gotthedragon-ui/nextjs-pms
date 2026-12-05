import { requireApiUser } from "@/lib/auth";
import { handle, parseId, type IdParams } from "@/lib/http";
import { rotateRoomICalToken } from "@/lib/service";

/** POST /api/rooms/:id/ical-token — new feed link for a leaked or shared-by-mistake link (manager only). */
export async function POST(_req: Request, { params }: IdParams) {
  return handle(async () => {
    const actor = await requireApiUser(["manager"]);
    return rotateRoomICalToken(parseId((await params).id), actor);
  });
}
