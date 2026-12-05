import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { ApiError } from "@/lib/errors";
import { todayInBangkok } from "@/lib/logic";
import { exportMonthlyReportCsv } from "@/lib/service";

/** GET /api/reports/monthly/export?month=YYYY-MM — download monthly report as Excel-ready CSV (UTF-8 BOM). */
export async function GET(req: Request) {
  try {
    await requireApiUser(["manager"]);
    const month = new URL(req.url).searchParams.get("month") ?? todayInBangkok().slice(0, 7);
    const { filename, csv } = await exportMonthlyReportCsv(month);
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
      return NextResponse.json({ error: { code: e.code, message: e.message, fields: e.fields } }, { status: e.status });
    }
    console.error("[api] report export error", e);
    return NextResponse.json(
      { error: { code: "internal_error", message: "ไม่สามารถส่งออกรายงานได้ กรุณาลองใหม่" } },
      { status: 500 },
    );
  }
}
