import { requireApiUser } from "@/lib/auth";
import { ApiError } from "@/lib/errors";
import { handle } from "@/lib/http";
import { previewLegacyImport } from "@/lib/service";
import { MAX_IMPORT_FILE_BYTES, generateImportTemplateCsv, parseSpreadsheetBuffer } from "@/lib/spreadsheet";

/**
 * POST /api/import/preview — Manager-only Step 1 (dry-run).
 * Accepts multipart/form-data (`file`: .xlsx or .csv) OR JSON `{ sample: true }`.
 * Validates every row & detects overlaps against DB + intra-file without writing anything.
 */
export async function POST(req: Request) {
  return handle(async () => {
    await requireApiUser(["manager"]);

    const contentType = req.headers.get("content-type") ?? "";
    let filename = "sample-bookings.csv";
    let buffer: Buffer;

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) {
        throw new ApiError(400, "missing_file", "กรุณาเลือกไฟล์ Excel (.xlsx) หรือไฟล์ .csv");
      }
      if (file.size > MAX_IMPORT_FILE_BYTES) {
        throw new ApiError(400, "file_too_large", "ไฟล์มีขนาดใหญ่เกิน 5 MB กรุณาแบ่งไฟล์ก่อนอัปโหลด");
      }
      filename = file.name || "bookings.xlsx";
      buffer = Buffer.from(await file.arrayBuffer());
    } else {
      const body = await req.json().catch(() => null);
      if (body && typeof body === "object" && "sample" in body && (body as { sample?: boolean }).sample) {
        filename = "mini-pms-sample.csv";
        buffer = Buffer.from(generateImportTemplateCsv(), "utf8");
      } else {
        throw new ApiError(400, "missing_file", "กรุณาอัปโหลดไฟล์ Excel (.xlsx) หรือไฟล์ .csv");
      }
    }

    const rows = await parseSpreadsheetBuffer(buffer, filename);
    const preview = await previewLegacyImport(rows);
    return { filename, ...preview };
  });
}
