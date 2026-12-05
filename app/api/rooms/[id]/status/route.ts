import { requireApiUser } from "@/lib/auth";
import { handle, parseId, readJson, type IdParams } from "@/lib/http";
import { setRoomStatus } from "@/lib/service";

/** POST /api/rooms/:id/status { status: "clean" | "dirty" | "out_of_order" } — housekeeping. */
export async function POST(req: Request, { params }: IdParams) {
  return handle(async () => {
    const actor = await requireApiUser(["manager", "reception", "housekeeping"]);
    return setRoomStatus(parseId((await params).id), (await readJson(req)).status, actor);
  });
}
