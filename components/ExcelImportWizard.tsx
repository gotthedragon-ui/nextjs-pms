"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { api, ClientError } from "@/lib/client";
import { formatSource, formatTHB, formatThaiDate, toCsv } from "@/lib/logic";
import type { ImportCommitResult, ImportPreviewItem, ImportPreviewResult } from "@/lib/service";
import Icon from "./Icon";
import RoomTag from "./RoomTag";

type PreviewPayload = ImportPreviewResult & { filename: string };
type FilterStatus = "all" | "ready" | "conflict" | "error";

const STATUS_BADGE: Record<ImportPreviewItem["status"], { cls: string; label: string }> = {
  ready: { cls: "ok", label: "พร้อมนำเข้า" },
  conflict: { cls: "conflict", label: "จองซ้อน" },
  error: { cls: "error", label: "ข้อมูลไม่ถูกต้อง" },
};

export default function ExcelImportWizard() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<PreviewPayload | null>(null);
  const [filter, setFilter] = useState<FilterStatus>("all");
  const [committed, setCommitted] = useState<(ImportCommitResult & { filename: string }) | null>(null);

  async function runPreviewFile(file: File) {
    setError("");
    setCommitted(null);
    setLoading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const data = await api<PreviewPayload>("POST", "/api/import/preview", fd);
      setPreview(data);
      setFilter(data.conflictCount + data.errorCount > 0 && data.readyCount === 0 ? "conflict" : "all");
    } catch (e) {
      setPreview(null);
      setError(e instanceof ClientError ? e.message : "อ่านไฟล์ไม่สำเร็จ กรุณาลองใหม่");
    } finally {
      setLoading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function runPreviewSample() {
    setError("");
    setCommitted(null);
    setLoading(true);
    try {
      const data = await api<PreviewPayload>("POST", "/api/import/preview", { sample: true });
      setPreview(data);
      setFilter("all");
    } catch (e) {
      setError(e instanceof ClientError ? e.message : "โหลดไฟล์ตัวอย่างไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  }

  async function commitReadyRows() {
    if (!preview) return;
    const readyItems = preview.items.filter((it) => it.status === "ready");
    if (readyItems.length === 0) return;
    if (
      readyItems.length >= 20 &&
      !window.confirm(`ยืนยันนำเข้าการจองจำนวน ${readyItems.length.toLocaleString("th-TH")} รายการเข้าสู่ระบบ?`)
    ) {
      return;
    }

    setCommitting(true);
    setError("");
    try {
      const res = await api<ImportCommitResult>("POST", "/api/import/commit", {
        filename: preview.filename,
        rows: readyItems.map((it) => ({
          line: it.line,
          roomId: it.roomId,
          roomNumber: it.roomNumber,
          guestName: it.guestName,
          contact: it.contact,
          guests: it.guests,
          checkIn: it.checkIn,
          checkOut: it.checkOut,
          rate: it.rate,
          source: it.source,
          note: it.note,
        })),
      });
      setCommitted({ ...res, filename: preview.filename });
      setPreview(null);
    } catch (e) {
      setError(e instanceof ClientError ? e.message : "นำเข้าข้อมูลไม่สำเร็จ กรุณาลองใหม่");
    } finally {
      setCommitting(false);
    }
  }

  function downloadIssueReport() {
    if (!preview) return;
    const issues = preview.items.filter((it) => it.status !== "ready");
    if (issues.length === 0) return;
    const csv = toCsv(
      ["บรรทัดในไฟล์", "สถานะ", "ห้อง", "ชื่อแขก", "เบอร์โทร", "เช็คอิน", "เช็คเอาท์", "สาเหตุ"],
      issues.map((it) => [
        it.line,
        STATUS_BADGE[it.status].label,
        it.roomNumber,
        it.guestName,
        it.contact,
        it.checkIn,
        it.checkOut,
        it.reason,
      ]),
    );
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mini-pms-import-issues.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const visibleItems = preview
    ? preview.items.filter((it) => (filter === "all" ? true : it.status === filter))
    : [];
  const issueCount = preview ? preview.conflictCount + preview.errorCount : 0;

  return (
    <div style={{ display: "grid", gap: 18 }}>
      {error && <div className="alert error" role="alert">{error}</div>}

      {committed && (
        <section className="card" style={{ borderColor: "var(--inhouse-dot)" }}>
          <div className="alert ok" role="status" style={{ marginBottom: 14 }}>
            <span>
              <b>นำเข้าการจองจากไฟล์ {committed.filename} เรียบร้อยแล้ว</b> — บันทึกสำเร็จ{" "}
              <b>{committed.imported.toLocaleString("th-TH")}</b> รายการ
              {committed.conflicts.length > 0 ? ` · ข้ามรายการจองซ้อน ${committed.conflicts.length} รายการ` : ""}
              {committed.errors.length > 0 ? ` · ข้ามข้อมูลไม่ถูกต้อง ${committed.errors.length} รายการ` : ""}
            </span>
          </div>
          {committed.conflicts.length > 0 && (
            <div className="alert warn" style={{ marginBottom: 14 }}>
              <div>
                <b>พบการจองซ้อนที่เกิดขึ้นระหว่างยืนยัน ({committed.conflicts.length} รายการ):</b>
                <ul style={{ margin: "6px 0 0" }}>
                  {committed.conflicts.slice(0, 10).map((c) => (
                    <li key={`${c.line}-${c.roomNumber}`}>
                      บรรทัด {c.line} · ห้อง {c.roomNumber} ({c.guestName}): {c.reason}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
          <div className="actions">
            <Link href="/bookings" className="btn primary">ดูรายการจองทั้งหมด</Link>
            <Link href="/calendar" className="btn">ดูผังห้องพัก</Link>
            <Link href="/audit" className="btn">ดูประวัติการนำเข้า</Link>
            <button type="button" className="btn" onClick={() => setCommitted(null)}>
              นำเข้าไฟล์อื่นเพิ่ม
            </button>
          </div>
        </section>
      )}

      {!preview && (
        <section className="card">
          <div className="card-head">
            <div className="actions">
              <span className="step-badge">1</span>
              <h2>เลือกไฟล์ Excel หรือ CSV จากเครื่อง</h2>
            </div>
            <div className="actions import-template-actions">
              <a href="/api/import/template?format=xlsx" className="btn small" download>
                <Icon name="download" size={16} /> ไฟล์ตัวอย่าง (.xlsx)
              </a>
              <a href="/api/import/template?format=csv" className="btn small" download>
                <Icon name="download" size={16} /> ไฟล์ตัวอย่าง (.csv)
              </a>
              <button type="button" className="btn small span-full" disabled={loading} onClick={() => void runPreviewSample()}>
                ทดลองด้วยข้อมูลตัวอย่าง
              </button>
            </div>
          </div>

          <div
            className={`import-dropzone ${dragging ? "dragging" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void runPreviewFile(file);
            }}
          >
            <input
              ref={inputRef}
              id="excel-file-input"
              type="file"
              accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              className="sr-only"
              disabled={loading}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void runPreviewFile(file);
              }}
            />
            <Icon name="upload" size={28} />
            <div>
              <b>{loading ? "กำลังอ่านและตรวจสอบไฟล์…" : "ลากไฟล์ Excel (.xlsx) หรือ .csv มาวางที่นี่"}</b>
              <div className="muted small" style={{ marginTop: 4 }}>
                ระบบจะตรวจสอบวันชนกันและข้อมูลที่ผิดพลาดให้ดูก่อน โดยยังไม่บันทึกลงฐานข้อมูล (รองรับสูงสุด 2,000 รายการ / 5 MB)
              </div>
            </div>
            <label htmlFor="excel-file-input" className="btn primary" style={{ cursor: loading ? "default" : "pointer" }}>
              {loading ? "กำลังตรวจสอบ…" : "เลือกไฟล์จากเครื่อง"}
            </label>
          </div>

          <div className="import-guide muted small">
            <b>คอลัมน์ที่รองรับ (ใช้หัวตารางภาษาไทยหรืออังกฤษได้):</b>{" "}
            <code>ห้อง</code>, <code>ชื่อแขก</code>, <code>เช็คอิน</code>, <code>เช็คเอาท์</code>{" "}
            (จำเป็น) · และ <code>เบอร์โทร</code>, <code>ผู้เข้าพัก</code>, <code>ราคาต่อคืน</code>, <code>ช่องทาง</code>, <code>หมายเหตุ</code> (ไม่บังคับ — หากเว้นราคาไว้จะดึงราคาห้องให้อัตโนมัติ และแปลงวันที่ทั้ง ค.ศ. / พ.ศ. เช่น <code>24/12/2569</code> หรือ <code>24 ธ.ค. 2569</code> ได้ทันที)
          </div>
        </section>
      )}

      {preview && (
        <>
          <section className="card">
            <div className="card-head">
              <div className="actions">
                <span className="step-badge">2</span>
                <h2>ตรวจสอบผลก่อนนำเข้า · {preview.filename}</h2>
              </div>
              <button
                type="button"
                className="btn small"
                disabled={committing}
                onClick={() => {
                  setPreview(null);
                  setError("");
                }}
              >
                เลือกไฟล์ใหม่
              </button>
            </div>

            <div className="grid cols-4" style={{ marginBottom: 16 }}>
              <div className="card stat">
                <div className="label">รายการทั้งหมดในไฟล์</div>
                <div className="value">{preview.total.toLocaleString("th-TH")}</div>
              </div>
              <div className="card stat">
                <div className="label">พร้อมนำเข้า</div>
                <div className="value" style={{ color: "var(--inhouse-ink)" }}>
                  {preview.readyCount.toLocaleString("th-TH")}
                </div>
              </div>
              <div className="card stat">
                <div className="label">จองซ้อน (จะถูกข้าม)</div>
                <div className="value" style={preview.conflictCount > 0 ? { color: "var(--dirty-ink)" } : undefined}>
                  {preview.conflictCount.toLocaleString("th-TH")}
                </div>
              </div>
              <div className="card stat">
                <div className="label">ข้อมูลไม่ครบ/ผิด (จะถูกข้าม)</div>
                <div className="value" style={preview.errorCount > 0 ? { color: "var(--ooo-ink)" } : undefined}>
                  {preview.errorCount.toLocaleString("th-TH")}
                </div>
              </div>
            </div>

            {issueCount > 0 && (
              <div className="alert warn" style={{ marginBottom: 16 }}>
                <span>
                  พบรายการที่ไม่สามารถนำเข้าได้ <b>{issueCount} รายการ</b> (จองซ้อน {preview.conflictCount} · ข้อมูลไม่ถูกต้อง {preview.errorCount})
                  — ระบบจะข้ามรายการเหล่านี้โดยอัตโนมัติ คุณสามารถดาวน์โหลดรายการที่มีปัญหาเก็บไว้แก้ไขใน Excel ได้
                </span>
              </div>
            )}

            <div className="toolbar import-toolbar" style={{ marginBottom: 0 }}>
              <div className="actions import-commit-actions">
                <button
                  type="button"
                  className="btn primary"
                  disabled={committing || preview.readyCount === 0}
                  onClick={() => void commitReadyRows()}
                >
                  {committing
                    ? "กำลังนำเข้าข้อมูล…"
                    : preview.readyCount > 0
                      ? `ยืนยันนำเข้า ${preview.readyCount.toLocaleString("th-TH")} รายการที่พร้อม`
                      : "ไม่มีรายการที่พร้อมนำเข้า"}
                </button>
                {issueCount > 0 && (
                  <button type="button" className="btn" onClick={downloadIssueReport}>
                    <Icon name="download" size={16} /> ดาวน์โหลดรายการที่ชน/ผิด ({issueCount})
                  </button>
                )}
              </div>
              <span className="spacer" />
              <div className="seg-group import-filter-tabs" role="tablist" aria-label="กรองรายการตรวจทาน">
                <button
                  type="button"
                  className={filter === "all" ? "active" : undefined}
                  onClick={() => setFilter("all")}
                >
                  ทั้งหมด ({preview.total})
                </button>
                <button
                  type="button"
                  className={filter === "ready" ? "active" : undefined}
                  onClick={() => setFilter("ready")}
                >
                  พร้อม ({preview.readyCount})
                </button>
                <button
                  type="button"
                  className={filter === "conflict" ? "active" : undefined}
                  onClick={() => setFilter("conflict")}
                >
                  ชนกัน ({preview.conflictCount})
                </button>
                <button
                  type="button"
                  className={filter === "error" ? "active" : undefined}
                  onClick={() => setFilter("error")}
                >
                  ข้อมูลผิด ({preview.errorCount})
                </button>
              </div>
            </div>
          </section>

          <section className="card" style={{ padding: 0 }}>
            {visibleItems.length === 0 ? (
              <div className="empty" style={{ padding: 20 }}>ไม่มีรายการในหมวดนี้</div>
            ) : (
              <>
                {visibleItems.length > 200 && (
                  <p className="muted small" style={{ padding: "12px 20px 0", margin: 0 }}>
                    แสดง 200 แถวแรกจาก {visibleItems.length.toLocaleString("th-TH")} แถวในหมวดนี้ (เมื่อกดยืนยัน ระบบจะนำเข้าครบทุกรายการที่พร้อม)
                  </p>
                )}
                <table className="rtable">
                  <thead>
                    <tr>
                      <th>ห้อง</th>
                      <th className="num">บรรทัด</th>
                      <th>แขก / ช่องทาง</th>
                      <th>ช่วงเข้าพัก</th>
                      <th className="num">ยอดรวม</th>
                      <th>สถานะ</th>
                      <th>รายละเอียด</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleItems.slice(0, 200).map((it) => (
                      <tr key={`${it.line}-${it.roomNumber}-${it.guestName}`}>
                        <td className="cell-head" data-label="">
                          <RoomTag number={it.roomNumber} muted={it.status === "error"} />
                          {it.roomType && <span className="muted small">{it.roomType}</span>}
                          <span className={`badge ${STATUS_BADGE[it.status].cls} mobile-only-badge`} style={{ marginLeft: "auto" }}>
                            {STATUS_BADGE[it.status].label}
                          </span>
                        </td>
                        <td className="num muted small" data-label="บรรทัดในไฟล์">{it.line}</td>
                        <td data-label="แขก">
                          <div>
                            <b>{it.guestName}</b>
                            <div className="muted small">
                              {it.guests} คน · {formatSource(it.source)}
                              {it.contact ? ` · ${it.contact}` : ""}
                            </div>
                          </div>
                        </td>
                        <td data-label="ช่วงเข้าพัก" style={{ whiteSpace: "nowrap" }}>
                          {it.checkIn && it.checkOut
                            ? `${formatThaiDate(it.checkIn)} – ${formatThaiDate(it.checkOut)} (${it.nights} คืน)`
                            : "-"}
                        </td>
                        <td className="num" data-label="ยอดรวม">
                          {it.total > 0 ? <b>{formatTHB(it.total)}</b> : "-"}
                        </td>
                        <td className="hide-on-mobile" data-label="สถานะ">
                          <span className={`badge ${STATUS_BADGE[it.status].cls}`}>{STATUS_BADGE[it.status].label}</span>
                        </td>
                        <td className="small cell-note" data-label="รายละเอียด">
                          {it.reason || <span className="muted">ผ่านการตรวจสอบ 3 ชั้น</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
