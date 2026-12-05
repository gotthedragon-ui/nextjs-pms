import Link from "next/link";
import Flash from "@/components/Flash";
import Icon from "@/components/Icon";
import RoomTag from "@/components/RoomTag";
import { requirePageUser } from "@/lib/auth";
import { PAYMENT_METHOD_LABEL, STATUS_LABEL, bookingTotal, formatTHB, formatThaiDate, formatThaiDateOnly, nights } from "@/lib/logic";
import { listBookings, listReceipts } from "@/lib/service";

export const dynamic = "force-dynamic";

export default async function ReceiptsPage({ searchParams }: { searchParams: Promise<{ msg?: string; room?: string }> }) {
  const user = await requirePageUser(["manager", "reception"], "/receipts");
  const { msg, room } = await searchParams;
  const [receipts, allBookings] = await Promise.all([listReceipts(), listBookings()]);
  // Voided receipts stay listed (marked) but count neither as money received nor as "receipt done" for a booking.
  const activeReceipts = receipts.filter((r) => !r.voidedAt);
  const issuedBookingIds = new Set(activeReceipts.map((r) => r.bookingId));
  const pendingBookings = allBookings
    .filter((b) => b.status !== "cancelled" && !issuedBookingIds.has(b.id))
    .sort((a, b) => b.checkIn.localeCompare(a.checkIn));
  const totalIssued = activeReceipts.reduce((sum, r) => sum + r.grandTotal, 0);
  const totalPending = pendingBookings.reduce((sum, b) => sum + bookingTotal(b), 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>ใบเสร็จรับเงิน</h1>
          <p className="page-sub">ออกใบเสร็จรับเงินพร้อมเลขที่เอกสารอัตโนมัติ เลือกแสดงภาษีมูลค่าเพิ่ม 7% และสั่งพิมพ์หรือบันทึกเป็น PDF ได้ทันที</p>
        </div>
        <div className="actions no-print">
          <a href="/api/receipts/export" className="btn small primary" download>
            <Icon name="download" size={16} /> ดาวน์โหลด Excel (.csv)
          </a>
          {user.role === "manager" && <Link href="/reports" className="btn small">ดูรายงานรายได้</Link>}
        </div>
      </div>
      <Flash msg={msg} room={room} />

      <div className="grid cols-4" style={{ marginBottom: 18 }}>
        <div className="card stat">
          <div className="label">ออกใบเสร็จแล้ว</div>
          <div className="value">{activeReceipts.length.toLocaleString("th-TH")}</div>
          {receipts.length > activeReceipts.length && (
            <div className="muted small">ยกเลิกแล้ว {(receipts.length - activeReceipts.length).toLocaleString("th-TH")} ฉบับ</div>
          )}
        </div>
        <div className="card stat">
          <div className="label">ยอดออกใบเสร็จรวม</div>
          <div className="value">{formatTHB(totalIssued)}</div>
        </div>
        <div className="card stat">
          <div className="label">รอออกใบเสร็จ</div>
          <div className="value">{pendingBookings.length.toLocaleString("th-TH")}</div>
        </div>
        <div className="card stat">
          <div className="label">ยอดรอออกใบเสร็จ</div>
          <div className="value">{formatTHB(totalPending)}</div>
        </div>
      </div>

      <section className="card" style={{ marginBottom: 18 }}>
        <div className="card-head">
          <h2>ใบเสร็จที่ออกแล้ว</h2>
          <span className="muted small">{receipts.length} ฉบับ</span>
        </div>
        {receipts.length === 0 ? (
          <div className="empty">
            ยังไม่มีใบเสร็จในระบบ · เลือกการจองด้านล่างเพื่อออกใบเสร็จใบแรก
          </div>
        ) : (
          <table className="rtable">
            <thead>
              <tr>
                <th>เลขที่ใบเสร็จ</th>
                <th>ห้อง</th>
                <th>ผู้ชำระเงิน</th>
                <th>ช่วงพัก</th>
                <th>วิธีชำระ</th>
                <th>วันที่ออก</th>
                <th className="num">ยอดรวม</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {receipts.map((rc) => (
                <tr key={rc.id}>
                  <td className="cell-head" data-label="">
                    <div>
                      <Link href={`/receipts/${rc.id}`}><b>{rc.receiptNo}</b></Link>
                      {rc.includeVat && <div className="muted small">รวม VAT 7%</div>}
                      {rc.voidedAt && <span className="badge cancelled">ยกเลิกแล้ว</span>}
                    </div>
                  </td>
                  <td data-label="ห้อง"><RoomTag number={rc.roomNumber} /></td>
                  <td data-label="ผู้ชำระเงิน">
                    <div>
                      {rc.payerName}
                      {rc.taxId && <div className="muted small">เลขผู้เสียภาษี: {rc.taxId}</div>}
                    </div>
                  </td>
                  <td data-label="ช่วงพัก">{rc.checkIn && rc.checkOut ? `${formatThaiDate(rc.checkIn)} – ${formatThaiDate(rc.checkOut)}` : "-"}</td>
                  <td data-label="วิธีชำระ">{PAYMENT_METHOD_LABEL[rc.paymentMethod]}</td>
                  <td data-label="วันที่ออก">{formatThaiDateOnly(rc.issuedAt)}</td>
                  <td className="num" data-label="ยอดรวม">
                    {rc.voidedAt ? <s className="muted">{formatTHB(rc.grandTotal)}</s> : <b>{formatTHB(rc.grandTotal)}</b>}
                  </td>
                  <td className="cell-action" style={{ textAlign: "right" }} data-label="">
                    <Link className="btn small" href={`/receipts/${rc.id}`}>ดู / พิมพ์</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <h2>การจองที่ยังไม่ออกใบเสร็จ</h2>
          <span className="muted small">{pendingBookings.length} รายการ</span>
        </div>
        {pendingBookings.length === 0 ? (
          <div className="empty">
            ออกใบเสร็จครบทุกรายการแล้ว · <Link href="/bookings">ดูรายการจองทั้งหมด</Link>
          </div>
        ) : (
          <table className="rtable">
            <thead>
              <tr>
                <th>ห้อง</th>
                <th>แขก</th>
                <th>ช่วงพัก</th>
                <th className="num">คืน</th>
                <th className="num">ยอดรวม</th>
                <th>สถานะ</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {pendingBookings.slice(0, 50).map((b) => (
                <tr key={b.id}>
                  <td className="cell-head" data-label=""><RoomTag number={b.roomNumber} /></td>
                  <td data-label="แขก">
                    <div>
                      <Link href={`/bookings/${b.id}`}><b>{b.guestName}</b></Link>
                      {b.contact && <div className="muted small">{b.contact}</div>}
                    </div>
                  </td>
                  <td data-label="ช่วงพัก">{formatThaiDate(b.checkIn)} – {formatThaiDate(b.checkOut)}</td>
                  <td className="num" data-label="จำนวนคืน">{nights(b)} คืน</td>
                  <td className="num" data-label="ยอดรวม"><b>{formatTHB(bookingTotal(b))}</b></td>
                  <td data-label="สถานะ"><span className={`badge ${b.status}`}>{STATUS_LABEL[b.status]}</span></td>
                  <td className="cell-action" style={{ textAlign: "right" }} data-label="">
                    <Link className="btn small primary" href={`/bookings/${b.id}?receipt=1`}>ออกใบเสร็จ</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
