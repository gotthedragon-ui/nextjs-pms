import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { ApiError } from "@/lib/errors";
import { exportReceiptsCsv } from "@/lib/service";

/** GET /api/receipts/export — download all issued receipts as Excel-ready CSV (UTF-8 BOM). */
export async function GET() {
  try {
    await requireApiUser(["manager", "reception"]);
    const { filename, csv } = await exportReceiptsCsv();
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof ApiError) {
      return NextResponse.json({ error: { code: e.code, message: e.message } }, { status: e.status });
    }
    console.error("[api] receipts export error", e);
    return NextResponse.json(
      { error: { code: "internal_error", message: "ไม่สามารถส่งออกรายการใบเสร็จได้ กรุณาลองใหม่" } },
      { status: 500 },
    );
  }
}
