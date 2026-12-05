import Link from "next/link";
import ExcelImportWizard from "@/components/ExcelImportWizard";
import { requirePageUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function ImportPage() {
  await requirePageUser(["manager"], "/import");

  return (
    <>
      <div className="page-head">
        <div>
          <h1>ย้ายข้อมูลการจองจาก Excel</h1>
          <p className="page-sub">
            สำหรับผู้จัดการนำเข้าการจองล่วงหน้าจากไฟล์ Excel (`.xlsx`) หรือ `.csv` — ตรวจวันชนกันทั้งหมดก่อนบันทึกจริงเพื่อป้องกันการจองซ้อน
          </p>
        </div>
        <Link href="/bookings" className="btn small">ดูรายการจองทั้งหมด</Link>
      </div>

      <ExcelImportWizard />
    </>
  );
}
