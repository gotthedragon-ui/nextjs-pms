// Spreadsheet (.xlsx & .csv) reader and template generator for legacy hotel booking migration.
import ExcelJS from "exceljs";
import { ApiError } from "./errors.ts";
import { addDays, normalizeImportRow, parseCsvRows, toCsv, todayInBangkok, type RawImportRow } from "./logic.ts";

export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_IMPORT_ROWS = 2000;

function unwrapExcelCell(value: ExcelJS.CellValue): unknown {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "object") {
    if ("result" in value && value.result !== undefined) return unwrapExcelCell(value.result as ExcelJS.CellValue);
    if ("text" in value && typeof value.text === "string") return value.text;
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text ?? "").join("");
    }
  }
  return String(value);
}

function decodeCsvBuffer(buf: Buffer): string {
  // Try strict UTF-8 first; fall back to Windows-874 (Thai ANSI default from older Windows Excel).
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    try {
      return new TextDecoder("windows-874").decode(buf);
    } catch {
      return buf.toString("utf8");
    }
  }
}

function isZipBuffer(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
}

/** Parses an uploaded .xlsx or .csv file into normalized RawImportRow entries. */
export async function parseSpreadsheetBuffer(buffer: Buffer, filename: string): Promise<RawImportRow[]> {
  if (buffer.length === 0) {
    throw new ApiError(400, "empty_file", "ไฟล์ว่างเปล่า กรุณาเลือกไฟล์ที่มีรายการจอง");
  }
  if (buffer.length > MAX_IMPORT_FILE_BYTES) {
    throw new ApiError(400, "file_too_large", "ไฟล์มีขนาดใหญ่เกิน 5 MB กรุณาแบ่งไฟล์หรือลบคอลัมน์ที่ไม่จำเป็น");
  }

  const lower = filename.toLowerCase();
  if (lower.endsWith(".xls") && !isZipBuffer(buffer)) {
    throw new ApiError(
      400,
      "unsupported_format",
      "ไฟล์ .xls แบบเก่าไม่รองรับ กรุณาเปิดใน Excel แล้วบันทึกเป็น .xlsx หรือ .csv (UTF-8) ก่อนอัปโหลด",
    );
  }

  if (lower.endsWith(".xlsx") || isZipBuffer(buffer)) {
    const wb = new ExcelJS.Workbook();
    try {
      // ExcelJS load accepts ArrayBuffer / Buffer; pass a clean Buffer copy to satisfy strict TS types.
      await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);
    } catch {
      throw new ApiError(400, "invalid_excel", "อ่านไฟล์ Excel (.xlsx) ไม่ได้ กรุณาตรวจสอบว่าไฟล์ไม่เสียหรือไม่ได้ใส่รหัสผ่าน");
    }

    const sheet = wb.worksheets.find((ws) => ws.actualRowCount > 0) ?? wb.worksheets[0];
    if (!sheet || sheet.actualRowCount < 2) {
      throw new ApiError(400, "empty_file", "ไม่พบรายการจองในไฟล์ Excel (ต้องมีแถวหัวตารางและข้อมูลอย่างน้อย 1 แถว)");
    }

    let headerRowIndex = -1;
    let headers: string[] = [];
    const results: RawImportRow[] = [];

    sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      const vals: unknown[] = [];
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        vals[colNumber - 1] = unwrapExcelCell(cell.value);
      });
      const nonEmpty = vals.some((v) => v !== undefined && v !== null && String(v).trim() !== "");
      if (!nonEmpty) return;

      if (headerRowIndex === -1) {
        headerRowIndex = rowNumber;
        headers = vals.map((v) => (v == null ? "" : String(v).trim()));
        return;
      }

      if (results.length >= MAX_IMPORT_ROWS) {
        throw new ApiError(400, "too_many_rows", `นำเข้าได้สูงสุด ${MAX_IMPORT_ROWS.toLocaleString("th-TH")} รายการต่อไฟล์`);
      }

      const obj: Record<string, unknown> = {};
      for (let i = 0; i < headers.length; i++) {
        if (headers[i]) obj[headers[i]] = vals[i] ?? "";
      }
      results.push(normalizeImportRow(obj, rowNumber));
    });

    if (results.length === 0) {
      throw new ApiError(400, "empty_file", "ไม่พบแถวข้อมูลใต้หัวตารางในไฟล์ Excel");
    }
    return results;
  }

  if (lower.endsWith(".csv") || lower.endsWith(".txt") || !lower.includes(".")) {
    const text = decodeCsvBuffer(buffer);
    const rows = parseCsvRows(text);
    if (rows.length === 0) {
      throw new ApiError(400, "empty_file", "ไม่พบรายการจองในไฟล์ CSV (ต้องมีแถวหัวตารางและข้อมูลอย่างน้อย 1 แถว)");
    }
    if (rows.length > MAX_IMPORT_ROWS) {
      throw new ApiError(400, "too_many_rows", `นำเข้าได้สูงสุด ${MAX_IMPORT_ROWS.toLocaleString("th-TH")} รายการต่อไฟล์`);
    }
    return rows.map((r, idx) => normalizeImportRow(r, idx + 2));
  }

  throw new ApiError(400, "unsupported_format", "รองรับเฉพาะไฟล์ Excel (.xlsx) หรือไฟล์ .csv เท่านั้น");
}

export function buildSampleImportRows(today = todayInBangkok()) {
  const base = addDays(today, 30);
  return [
    {
      room: "105",
      guest: "สมหญิง รักสงบ",
      contact: "081-555-0105",
      guests: 2,
      checkIn: addDays(base, 0),
      checkOut: addDays(base, 2),
      rate: 1200,
      source: "โทรศัพท์",
      note: "ย้ายจาก Excel เดิม ขอชั้นล่าง",
    },
    {
      room: "204",
      guest: "David Miller",
      contact: "david@example.com",
      guests: 2,
      checkIn: addDays(base, 1),
      checkOut: addDays(base, 4),
      rate: 1800,
      source: "Agoda",
      note: "หมายเลข Agoda #88421",
    },
    {
      room: "301",
      guest: "ครอบครัววัฒนากูล",
      contact: "089-777-0301",
      guests: 4,
      checkIn: addDays(base, 3),
      checkOut: addDays(base, 5),
      rate: 3500,
      source: "LINE",
      note: "ขอเตียงเสริม 1 เตียง",
    },
  ];
}

const TEMPLATE_HEADERS = ["ห้อง", "ชื่อแขก", "เบอร์โทร", "ผู้เข้าพัก", "เช็คอิน", "เช็คเอาท์", "ราคาต่อคืน", "ช่องทาง", "หมายเหตุ"];

export async function generateImportTemplateXlsx(today = todayInBangkok()): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("รายการจองล่วงหน้า");
  ws.columns = [
    { header: TEMPLATE_HEADERS[0], key: "room", width: 10 },
    { header: TEMPLATE_HEADERS[1], key: "guest", width: 24 },
    { header: TEMPLATE_HEADERS[2], key: "contact", width: 20 },
    { header: TEMPLATE_HEADERS[3], key: "guests", width: 12 },
    { header: TEMPLATE_HEADERS[4], key: "checkIn", width: 14 },
    { header: TEMPLATE_HEADERS[5], key: "checkOut", width: 14 },
    { header: TEMPLATE_HEADERS[6], key: "rate", width: 14 },
    { header: TEMPLATE_HEADERS[7], key: "source", width: 16 },
    { header: TEMPLATE_HEADERS[8], key: "note", width: 32 },
  ];

  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF143F38" } };
  headerRow.alignment = { vertical: "middle", horizontal: "center" };
  headerRow.height = 24;
  ws.views = [{ state: "frozen", ySplit: 1 }];

  for (const r of buildSampleImportRows(today)) {
    ws.addRow(r);
  }

  const arr = await wb.xlsx.writeBuffer();
  return Buffer.from(arr);
}

export function generateImportTemplateCsv(today = todayInBangkok()): string {
  const rows = buildSampleImportRows(today).map((r) => [
    r.room,
    r.guest,
    r.contact,
    r.guests,
    r.checkIn,
    r.checkOut,
    r.rate,
    r.source,
    r.note,
  ]);
  return toCsv(TEMPLATE_HEADERS, rows);
}
