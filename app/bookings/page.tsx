import Link from "next/link";
import RoomTag from "@/components/RoomTag";
import { requirePageUser } from "@/lib/auth";
import { STATUS_LABEL, bookingTotal, formatBookingRef, formatSource, formatTHB, formatThaiDate, nights } from "@/lib/logic";
import { listBookings, listReceipts } from "@/lib/service";

export const dynamic = "force-dynamic";

const FILTERS: { key: string; label: string }[] = [
  { key: "active", label: "กำลังดำเนินการ (ยืนยันแล้ว / เช็คอิน)" },
  { key: "", label: "ทั้งหมด" },
  { key: "confirmed", label: STATUS_LABEL.confirmed },
  { key: "checked_in", label: STATUS_LABEL.checked_in },
  { key: "checked_out", label: STATUS_LABEL.checked_out },
  { key: "cancelled", label: STATUS_LABEL.cancelled },
];

export default async function BookingsPage({ searchParams }: { searchParams: Promise<{ q?: string; f?: string }> }) {
  await requirePageUser(["manager", "reception"], "/bookings");
  const { q = "", f = "active" } = await searchParams;
  const [rows, receipts] = await Promise.all([
    listBookings({ status: f || null, q: q.trim() || null }),
    listReceipts(),
  ]);
  const receiptByBookingId = new Map(receipts.filter((r) => !r.voidedAt).map((r) => [r.bookingId, r]));
  const filtered = q !== "" || f !== "active";

  return (
    <>
      <div className="page-head">
        <div>
          <h1>รายการจอง</h1>
          <p className="page-sub">ค้นหา ตรวจสอบ แก้ไข เปลี่ยนสถานะ และออกใบเสร็จจากการจองทั้งหมดในระบบ</p>
        </div>
        <Link href="/bookings/new" className="btn small primary">+ จองห้องใหม่</Link>
      </div>

      <form className="toolbar filter-bar" action="/bookings">
        <input id="bookings-q" name="q" className="search-input span-full" defaultValue={q} placeholder="ค้นหาชื่อแขก / เบอร์โทร / อีเมล / เลขห้อง" />
        <select id="bookings-status" name="f" className="span-full" defaultValue={f} aria-label="สถานะ">
          {FILTERS.map((x) => (
            <option key={x.key} value={x.key}>{x.label}</option>
          ))}
        </select>
        <button className="btn small primary">ค้นหา</button>
        {filtered ? <Link className="btn small" href="/bookings">ล้างตัวกรอง</Link> : <span className="muted" style={{ justifySelf: "end" }}>{rows.length.toLocaleString("th-TH")} รายการ</span>}
        {filtered && (
          <>
            <span className="spacer" />
            <span className="muted span-full">{rows.length.toLocaleString("th-TH")} รายการ</span>
          </>
        )}
      </form>

      {rows.length > 500 && (
        <p className="muted small" style={{ marginTop: -6 }}>
          แสดง 500 รายการแรกจากทั้งหมด {rows.length.toLocaleString("th-TH")} รายการ — ใช้ช่องค้นหาเพื่อกรองให้แคบลง
        </p>
      )}

      <div className="card" style={{ padding: 0 }}>
        {rows.length === 0 ? (
          <div className="empty" style={{ padding: 20 }}>
            ไม่พบการจอง ·{" "}
            {filtered ? <Link href="/bookings">ล้างตัวกรอง</Link> : <Link href="/calendar">ดูผังห้อง</Link>} หรือ{" "}
            <Link href="/bookings/new">สร้างการจองใหม่</Link>
          </div>
        ) : (
          <table className="rtable">
            <thead>
              <tr>
                <th>ห้อง</th>
                <th>แขก</th>
                <th>เข้า</th>
                <th>ออก</th>
                <th className="num">คน</th>
                <th className="num">คืน</th>
                <th className="num">ยอดรวม</th>
                <th>ช่องทาง</th>
                <th>สถานะ</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 500).map((b) => {
                const rc = receiptByBookingId.get(b.id);
                return (
                  <tr key={b.id}>
                    <td className="cell-head" data-label="">
                      <RoomTag number={b.roomNumber} />
                    </td>
                    <td data-label="แขก">
                      <div>
                        <Link href={`/bookings/${b.id}`}><b>{b.guestName}</b></Link>
                        <div className="muted small">
                          {formatBookingRef(b.id)}
                          {b.contact ? ` · ${b.contact}` : ""}
                          {rc && (
                            <>
                              {" · "}
                              <Link href={`/receipts/${rc.id}`}>{rc.receiptNo}</Link>
                            </>
                          )}
                        </div>
                      </div>
                    </td>
                    <td data-label="เช็คอิน">{formatThaiDate(b.checkIn)}</td>
                    <td data-label="เช็คเอาท์">{formatThaiDate(b.checkOut)}</td>
                    <td className="num" data-label="ผู้เข้าพัก">{b.guests} คน</td>
                    <td className="num" data-label="จำนวนคืน">{nights(b)} คืน</td>
                    <td className="num" data-label="ยอดรวม"><b>{formatTHB(bookingTotal(b))}</b></td>
                    <td data-label="ช่องทาง">{formatSource(b.source)}</td>
                    <td data-label="สถานะ"><span className={`badge ${b.status}`}>{STATUS_LABEL[b.status]}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
