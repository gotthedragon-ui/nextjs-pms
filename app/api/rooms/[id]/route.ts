import { requireApiUser } from "@/lib/auth";
import { handle, parseId, readJson, type IdParams } from "@/lib/http";
import { deleteRoom, getRoom, updateRoom } from "@/lib/service";

export async function GET(_req: Request, { params }: IdParams) {
  return handle(async () => {
    await requireApiUser(["manager", "reception", "housekeeping"]);
    return getRoom(parseId((await params).id));
  });
}

/** PATCH /api/rooms/:id { number?, type?, rate? } */
export async function PATCH(req: Request, { params }: IdParams) {
  return handle(async () => {
    const actor = await requireApiUser(["manager"]);
    return updateRoom(parseId((await params).id), await readJson(req), actor);
  });
}

/** DELETE /api/rooms/:id — only rooms that were never booked. */
export async function DELETE(_req: Request, { params }: IdParams) {
  return handle(async () => {
    const actor = await requireApiUser(["manager"]);
    return deleteRoom(parseId((await params).id), actor);
  }, 204);
}
