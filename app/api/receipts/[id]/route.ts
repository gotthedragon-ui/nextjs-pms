import { requireApiUser } from "@/lib/auth";
import { handle, parseId, type IdParams } from "@/lib/http";
import { getReceipt } from "@/lib/service";

/** GET /api/receipts/:id — fetch one issued receipt. */
export async function GET(_req: Request, { params }: IdParams) {
  return handle(async () => {
    await requireApiUser(["manager", "reception"]);
    return getReceipt(parseId((await params).id));
  });
}
