// One-time CLI tool for migrating legacy Excel (.xlsx) or CSV bookings into Mini PMS.
// Usage:
//   npm run import:csv -- path/to/bookings.xlsx --dry-run
//   npm run import:csv -- path/to/bookings.csv
// Shares the exact same 2-step validation & 3-layer anti-double-booking service as the web /import page.

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { getDb } from "../lib/db.ts";
import { commitLegacyImport, previewLegacyImport } from "../lib/service.ts";
import { parseSpreadsheetBuffer } from "../lib/spreadsheet.ts";

const IMPORT_ACTOR = { username: "cli-import", displayName: "นำเข้าไฟล์ Excel/CSV (CLI)", role: "manager" };

export interface CsvImportReport {
  total: number;
  imported: number;
  conflicts: { line: number; room: string; guest: string; reason: string }[];
  errors: { line: number; room: string; guest: string; reason: string }[];
  dryRun: boolean;
}

export async function runCsvImport(csvText: string, options: { dryRun?: boolean; filename?: string } = {}): Promise<CsvImportReport> {
  const dryRun = Boolean(options.dryRun);
  const rows = await parseSpreadsheetBuffer(Buffer.from(csvText, "utf8"), options.filename ?? "import.csv");

  if (dryRun) {
    const preview = await previewLegacyImport(rows);
    return {
      total: preview.total,
      imported: preview.readyCount,
      conflicts: preview.items
        .filter((it) => it.status === "conflict")
        .map((it) => ({ line: it.line, room: it.roomNumber, guest: it.guestName, reason: it.reason })),
      errors: preview.items
        .filter((it) => it.status === "error")
        .map((it) => ({ line: it.line, room: it.roomNumber, guest: it.guestName, reason: it.reason })),
      dryRun: true,
    };
  }

  const committed = await commitLegacyImport(rows, IMPORT_ACTOR, options.filename ?? "import.csv");
  return {
    total: committed.total,
    imported: committed.imported,
    conflicts: committed.conflicts.map((c) => ({ line: c.line, room: c.roomNumber, guest: c.guestName, reason: c.reason })),
    errors: committed.errors.map((e) => ({ line: e.line, room: e.roomNumber, guest: e.guestName, reason: e.reason })),
    dryRun: false,
  };
}

const isCliEntry = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isCliEntry) {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const fileArg = args.find((a) => !a.startsWith("--"));

  if (!fileArg) {
    console.log("วิธีใช้งาน: npm run import:csv -- <ไฟล์.xlsx หรือ .csv> [--dry-run]");
    console.log("รองรับไฟล์ Excel (.xlsx) และ CSV (UTF-8 / Windows-874) พร้อมวันที่ ค.ศ. และ พ.ศ.");
    process.exit(1);
  }

  const fullPath = path.resolve(fileArg);
  if (!fs.existsSync(fullPath)) {
    console.error(`ไม่พบไฟล์: ${fullPath}`);
    process.exit(1);
  }

  const db = getDb();
  try {
    const buf = fs.readFileSync(fullPath);
    const filename = path.basename(fullPath);
    const rows = await parseSpreadsheetBuffer(buf, filename);
    const res = dryRun
      ? await (async () => {
          const p = await previewLegacyImport(rows);
          return {
            total: p.total,
            imported: p.readyCount,
            conflicts: p.items.filter((i) => i.status === "conflict").map((i) => ({ line: i.line, room: i.roomNumber, guest: i.guestName, reason: i.reason })),
            errors: p.items.filter((i) => i.status === "error").map((i) => ({ line: i.line, room: i.roomNumber, guest: i.guestName, reason: i.reason })),
          };
        })()
      : await (async () => {
          const c = await commitLegacyImport(rows, IMPORT_ACTOR, filename);
          return {
            total: c.total,
            imported: c.imported,
            conflicts: c.conflicts.map((i) => ({ line: i.line, room: i.roomNumber, guest: i.guestName, reason: i.reason })),
            errors: c.errors.map((i) => ({ line: i.line, room: i.roomNumber, guest: i.guestName, reason: i.reason })),
          };
        })();

    console.log(`\n=== สรุปผลการ${dryRun ? "ตรวจสอบ (--dry-run ยังไม่บันทึกลงฐานข้อมูล)" : "นำเข้าข้อมูล"} (${db.dialect}) ===`);
    console.log(`ไฟล์: ${filename}`);
    console.log(`ทั้งหมด: ${res.total} แถว`);
    console.log(`${dryRun ? "พร้อมนำเข้า" : "นำเข้าสำเร็จ"}: ${res.imported} รายการ`);
    console.log(`จองซ้อน/ชนกัน (ข้าม): ${res.conflicts.length} รายการ`);
    console.log(`ข้อมูลไม่ถูกต้อง (ข้าม): ${res.errors.length} รายการ`);

    if (res.conflicts.length > 0) {
      console.log("\nรายการที่ชนกัน:");
      for (const c of res.conflicts.slice(0, 30)) {
        console.log(`  บรรทัด ${c.line} · ห้อง ${c.room} (${c.guest}): ${c.reason}`);
      }
    }
    if (res.errors.length > 0) {
      console.log("\nรายการที่ข้อมูลไม่ถูกต้อง:");
      for (const e of res.errors.slice(0, 30)) {
        console.log(`  บรรทัด ${e.line} · ห้อง ${e.room} (${e.guest}): ${e.reason}`);
      }
    }
  } finally {
    await db.close();
  }
}
