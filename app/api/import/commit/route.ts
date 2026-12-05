import { requireApiUser } from "@/lib/auth";
import { ApiError } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { commitLegacyImport } from "@/lib/service";
import { MAX_IMPORT_ROWS } from "@/lib/spreadsheet";

/**
 * POST /api/import/commit — Manager-only Step 2 (commit validated rows).
 * Re-validates every row and saves through the 3-layer anti-double-booking rules.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireApiUser(["manager"]);
    const body = await readJson(req);
    const rows = body.rows;
    const filename = typeof body.filename === "string" ? body.filename.slice(0, 120) : "";

    if (!Array.isArray(rows) || rows.length === 0) {
      throw new ApiError(400, "empty_rows", "ไม่มีรายการที่พร้อมนำเข้า");
    }
    if (rows.length > MAX_IMPORT_ROWS) {
      throw new ApiError(400, "too_many_rows", `นำเข้าได้สูงสุด ${MAX_IMPORT_ROWS.toLocaleString("th-TH")} รายการต่อครั้ง`);
    }

    return commitLegacyImport(rows, actor, filename);
  }, 201);
}
