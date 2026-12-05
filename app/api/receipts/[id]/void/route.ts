import { requireApiUser } from "@/lib/auth";
import { handle, parseId, readJson, type IdParams } from "@/lib/http";
import { voidReceipt } from "@/lib/service";

/** POST /api/receipts/:id/void { reason } — manager only: void an issued receipt (refund / correction). */
export async function POST(req: Request, { params }: IdParams) {
  return handle(async () => {
    const actor = await requireApiUser(["manager"]);
    const id = parseId((await params).id);
    const { reason } = await readJson(req);
    return voidReceipt(id, reason, actor);
  });
}
