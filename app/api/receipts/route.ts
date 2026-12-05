import { requireApiUser } from "@/lib/auth";
import { handle, readJson } from "@/lib/http";
import { todayInBangkok } from "@/lib/logic";
import { issueReceipt, listReceipts } from "@/lib/service";

/** GET /api/receipts — list all issued receipts. */
export function GET() {
  return handle(async () => {
    await requireApiUser(["manager", "reception"]);
    return listReceipts();
  });
}

/** POST /api/receipts { bookingId, payerName, taxId?, paymentMethod, includeVat? } */
export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireApiUser(["manager", "reception"]);
    return issueReceipt(await readJson(req), todayInBangkok(), actor);
  }, 201);
}
