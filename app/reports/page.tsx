import Link from "next/link";
import Icon from "@/components/Icon";
import PrintButton from "@/components/PrintButton";
import { requirePageUser } from "@/lib/auth";
import { formatSource, formatTHB, formatThaiMonth, todayInBangkok } from "@/lib/logic";
import { getMonthlyReport } from "@/lib/service";

export const dynamic = "force-dynamic";

function shiftMonth(month: string, delta: number) {
  const [y, m] = month.split("-").map(Number);
  const idx = y * 12 + (m - 1) + delta;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
}

const pct = (x: number) => (x * 100).toFixed(1) + "%";

export default async function Reports({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requirePageUser(["manager"], "/reports");
  const sp = await searchParams;
  const current = todayInBangkok().slice(0, 7);
  const month = sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : current;
  const trend = await Promise.all(Array.from({ length: 6 }, (_, i) => getMonthlyReport(shiftMonth(month, i - 5))));
  const r = trend[5];
  const revPar = r.availableRoomNights ? r.revenue / r.availableRoomNights : 0;
  const totalBookings = r.bySource.reduce((sum, s) => sum + s.bookings, 0);

  return (
    <>
      <div className="print-only print-letterhead">
        <div>
          <div className="receipt-hotel">BUTIK HOTEL</div>
          <div className="muted small">รายงานสรุปผลการดำเนินงานประจำเดือน</div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontWeight: 700 }}>{formatThaiMonth(month)}</div>
          <div className="muted small">ห้องพักทั้งหมด {r.roomCount} ห้อง</div>
        </div>
      </div>

      <div className="page-head">
        <div>
          <h1>รายงานประจำเดือน · {formatThaiMonth(month)}</h1>
          <p className="page-sub">คำนวณเฉพาะคืนที่เข้าพักในเดือนนี้ · ไม่รวมรายการที่ยกเลิก · แยกให้ดูทั้งรายได้จริงและยอดจองล่วงหน้า</p>
        </div>
        <div className="actions no-print">
          <a href={`/api/reports/monthly/export?month=${month}`} className="btn small primary" download>
            <Icon name="download" size={16} /> ดาวน์โหลด Excel (.csv)
          </a>
          <PrintButton label="พิมพ์รายงาน" />
        </div>
      </div>

      <form className="toolbar filter-bar no-print" action="/reports">
        <Link className="btn small" href={`/reports?month=${shiftMonth(month, -1)}`}>← เดือนก่อน</Link>
        <Link className="btn small" href={`/reports?month=${shiftMonth(month, 1)}`}>เดือนถัดไป →</Link>
        <input id="report-month" type="month" name="month" defaultValue={month} aria-label="เลือกเดือน" />
        <button className="btn small primary">ดูเดือนนี้</button>
        {month !== current && <Link className="btn small span-full" href="/reports">กลับเดือนปัจจุบัน</Link>}
      </form>

      <div className="grid cols-4" style={{ marginBottom: 18 }}>
        <div className="card stat">
          <div className="label">อัตราการเข้าพัก (Occupancy)</div>
          <div className="value">{pct(r.occupancy)}</div>
          <div className="muted small">
            {r.soldRoomNights.toLocaleString("th-TH")} / {r.availableRoomNights.toLocaleString("th-TH")} คืน ({r.roomCount} ห้อง × {r.daysInMonth} วัน)
          </div>
        </div>
        <div className="card stat">
          <div className="label">รายได้ค่าห้องรวม</div>
          <div className="value">{formatTHB(r.revenue)}</div>
          <div className="muted small">
            จริง {formatTHB(r.realizedRevenue)} · ล่วงหน้า {formatTHB(r.upcomingRevenue)}
          </div>
        </div>
        <div className="card stat">
          <div className="label">ราคาขายเฉลี่ยต่อคืน (ADR)</div>
          <div className="value">{formatTHB(r.adr)}</div>
          <div className="muted small">เฉลี่ยต่อห้องทั้งหมด {formatTHB(revPar)} (RevPAR)</div>
        </div>
        <div className="card stat">
          <div className="label">เวลาทำความสะอาดเฉลี่ย</div>
          <div className="value">
            {r.turnaround.avgMinutes != null ? `${r.turnaround.avgMinutes} นาที` : "—"}
          </div>
          <div className="muted small">
            {r.turnaround.completedCount > 0
              ? `บันทึกแล้ว ${r.turnaround.completedCount} ครั้งในเดือนนี้`
              : "เริ่มเก็บสถิติเมื่อแม่บ้านกดทำเสร็จ"}
          </div>
        </div>
      </div>

      <section className="card" style={{ marginBottom: 18 }}>
        <div className="card-head">
          <h2>แยกตามประเภทห้องพัก</h2>
          <span className="muted small">
            เข้าพักแล้ว {r.realizedRoomNights} คืน · จองล่วงหน้า {r.upcomingRoomNights} คืน
          </span>
        </div>
        <table className="rtable">
          <thead>
            <tr>
              <th>ประเภทห้อง</th>
              <th className="num">จำนวนห้อง</th>
              <th className="num">คืนที่ขายได้</th>
              <th>อัตราการเข้าพัก</th>
              <th className="num">รายได้</th>
              <th className="num">เฉลี่ย/คืน (ADR)</th>
            </tr>
          </thead>
          <tbody>
            {r.byRoomType.map((t) => (
              <tr key={t.type}>
                <td className="cell-head" data-label=""><b>{t.type}</b></td>
                <td className="num" data-label="จำนวนห้อง">{t.roomCount} ห้อง</td>
                <td className="num" data-label="คืนที่ขายได้">{t.soldRoomNights} / {t.availableRoomNights}</td>
                <td data-label="อัตราการเข้าพัก">
                  <div className="occ-bar-wrap">
                    <div className="occ-bar-track">
                      <div className="occ-bar-fill" style={{ width: pct(Math.min(t.occupancy, 1)) }} />
                    </div>
                    <span className="occ-bar-pct">{pct(t.occupancy)}</span>
                  </div>
                </td>
                <td className="num" data-label="รายได้"><b>{formatTHB(t.revenue)}</b></td>
                <td className="num" data-label="เฉลี่ย/คืน">{formatTHB(t.adr)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div className="grid cols-2">
        <section className="card">
          <div className="card-head">
            <h2>แยกตามช่องทาง</h2>
            <span className="muted small">{r.bySource.length} ช่องทาง</span>
          </div>
          {r.bySource.length === 0 ? (
            <div className="empty">
              ไม่มีการจองในเดือนนี้ · <Link href="/bookings/new">สร้างการจองใหม่</Link> หรือ <Link href="/calendar">ดูผังห้อง</Link>
            </div>
          ) : (
            <table className="rtable">
              <thead>
                <tr><th>ช่องทาง</th><th className="num">การจอง</th><th className="num">คืน</th><th className="num">รายได้</th><th className="num">สัดส่วน</th></tr>
              </thead>
              <tbody>
                {r.bySource.map((s) => (
                  <tr key={s.source}>
                    <td className="cell-head" data-label=""><b>{formatSource(s.source)}</b></td>
                    <td className="num" data-label="จำนวนการจอง">{s.bookings}</td>
                    <td className="num" data-label="จำนวนคืน">{s.roomNights}</td>
                    <td className="num" data-label="รายได้"><b>{formatTHB(s.revenue)}</b></td>
                    <td className="num" data-label="สัดส่วน">{pct(r.revenue ? s.revenue / r.revenue : 0)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td className="cell-head" data-label=""><b>รวมทั้งหมด</b></td>
                  <td className="num" data-label="จำนวนการจอง">{totalBookings}</td>
                  <td className="num" data-label="จำนวนคืน">{r.soldRoomNights}</td>
                  <td className="num" data-label="รายได้"><b>{formatTHB(r.revenue)}</b></td>
                  <td className="num" data-label="สัดส่วน">100.0%</td>
                </tr>
              </tfoot>
            </table>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>แนวโน้ม 6 เดือนล่าสุด</h2>
            <span className="muted small">คลิกเดือนเพื่อดูรายละเอียด</span>
          </div>
          <table className="rtable">
            <thead>
              <tr><th>เดือน</th><th>อัตราการเข้าพัก</th><th className="num">รายได้</th><th className="num">เฉลี่ย/คืน</th></tr>
            </thead>
            <tbody>
              {trend.map((t) => (
                <tr key={t.month} className={t.month === month ? "active-row" : undefined}>
                  <td className="cell-head" data-label="">
                    <Link href={`/reports?month=${t.month}`}><b>{formatThaiMonth(t.month)}</b></Link>
                  </td>
                  <td data-label="อัตราการเข้าพัก">
                    <div className="occ-bar-wrap">
                      <div className="occ-bar-track">
                        <div className="occ-bar-fill" style={{ width: pct(Math.min(t.occupancy, 1)) }} />
                      </div>
                      <span className="occ-bar-pct">{pct(t.occupancy)}</span>
                    </div>
                  </td>
                  <td className="num" data-label="รายได้"><b>{formatTHB(t.revenue)}</b></td>
                  <td className="num" data-label="เฉลี่ย/คืน">{formatTHB(t.adr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </>
  );
}
