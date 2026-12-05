import { requireApiUser } from "@/lib/auth";
import { handle, readJson } from "@/lib/http";
import { createRoom, listRooms } from "@/lib/service";

/** GET /api/rooms — all rooms. */
export function GET() {
  return handle(async () => {
    await requireApiUser(["manager", "reception", "housekeeping"]);
    return listRooms();
  });
}

/** POST /api/rooms { number, type, rate } */
export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireApiUser(["manager"]);
    return createRoom(await readJson(req), actor);
  }, 201);
}
