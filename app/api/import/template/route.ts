import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { ApiError } from "@/lib/errors";
import { generateImportTemplateCsv, generateImportTemplateXlsx } from "@/lib/spreadsheet";

/** GET /api/import/template?format=xlsx|csv — downloads a ready-to-fill Excel or CSV template. */
export async function GET(req: Request) {
  try {
    await requireApiUser(["manager"]);
    const format = new URL(req.url).searchParams.get("format") === "csv" ? "csv" : "xlsx";

    if (format === "csv") {
      const csv = generateImportTemplateCsv();
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="mini-pms-bookings-template.csv"',
          "Cache-Control": "no-store",
        },
      });
    }

    const buf = await generateImportTemplateXlsx();
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="mini-pms-bookings-template.xlsx"',
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof ApiError) {
      return NextResponse.json({ error: { code: e.code, message: e.message } }, { status: e.status });
    }
    console.error("[api] template download error", e);
    return NextResponse.json(
      { error: { code: "internal_error", message: "ไม่สามารถสร้างไฟล์ตัวอย่างได้ กรุณาลองใหม่" } },
      { status: 500 },
    );
  }
}
