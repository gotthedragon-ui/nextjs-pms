import Link from "next/link";
import { notFound } from "next/navigation";
import ActionButton from "@/components/ActionButton";
import BookingForm from "@/components/BookingForm";
import Flash from "@/components/Flash";
import IssueReceiptForm from "@/components/IssueReceiptForm";
import PrintButton from "@/components/PrintButton";
import RoomTag from "@/components/RoomTag";
import { requirePageUser } from "@/lib/auth";
import { ApiError } from "@/lib/errors";
import {
  AUDIT_ACTION_LABEL,
  ROOM_STATUS_LABEL,
  STATUS_LABEL,
  bookingTotal,
  formatBookingRef,
  formatSource,
  formatTHB,
  formatThaiDate,
  formatThaiDateTime,
  nights,
  type Booking,
} from "@/lib/logic";
import { getBooking, getRoom, listReceiptsForBooking, listAuditLogs, listBookings, listRooms } from "@/lib/service";

export const dynamic = "force-dynamic";

export default async function BookingDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ msg?: string; room?: string; edit?: string; receipt?: string }>;
}) {
  const { id } = await params;
  await requirePageUser(["manager", "reception"], `/bookings/${id}`);
  const { msg, room: roomNo, edit, receipt: showReceipt } = await searchParams;
  if (!/^\d+$/.test(id)) notFound();
  const numericId = Number(id);
  if (!Number.isSafeInteger(numericId) || numericId <= 0) notFound();

  let b: Booking;
  try {
    b = await getBooking(numericId);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
  const editable = b.status === "confirmed" || b.status === "checked_in";
  const [room, bookingReceipts, inHouseBookings, allRooms, history] = await Promise.all([
    getRoom(b.roomId),
    listReceiptsForBooking(b.id),
    b.status === "confirmed" ? listBookings({ status: "checked_in" }) : Promise.resolve([]),
    editable && edit ? listRooms() : Promise.resolve([]),
    listAuditLogs({ entityType: "booking", entityId: b.id, limit: 20 }),
  ]);
  const existingReceipt = bookingReceipts.find((r) => !r.voidedAt) ?? null;
  const voidedReceipts = bookingReceipts.filter((r) => r.voidedAt);
  const canIssueReceipt = b.status !== "cancelled" && !existingReceipt;
  const receiptOutdated =
    !!existingReceipt &&
    (existingReceipt.checkIn !== b.checkIn ||
      existingReceipt.checkOut !== b.checkOut ||
      existingReceipt.roomNumber !== room.number ||
      existingReceipt.grandTotal !== bookingTotal(b));
  const self = `/bookings/${b.id}`;
  const statusUrl = `/api/bookings/${b.id}/status`;
  const occupant = inHouseBookings.find((other) => other.roomId === b.roomId && other.id !== b.id);
  const checkInBlocked = !!occupant || room.status === "out_of_order";
  const checkInWarn = checkInBlocked || room.status !== "clean";

  return (
    <>
      <div className="print-only print-letterhead">
        <div>
          <div className="receipt-hotel">BUTIK HOTEL</div>
          <div className="muted small">โรงแรมบูติก 30 ห้อง · ใบยืนยันการจองห้องพัก</div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontWeight: 700 }}>{formatBookingRef(b.id)}</div>
          <div className="muted small">สถานะ: {STATUS_LABEL[b.status]}</div>
        </div>
      </div>

      <div className="toolbar">
        <Link className="btn small no-print" href="/bookings">← การจอง</Link>
        <RoomTag number={room.number} size="lg" muted={room.status === "out_of_order"} />
        <div>
          <h1 style={{ margin: 0 }}>{b.guestName}</h1>
          <div className="muted small">{formatBookingRef(b.id)} · {formatSource(b.source)}</div>
        </div>
        <span className={`badge ${b.status}`}>{STATUS_LABEL[b.status]}</span>
        <span className="spacer" />
        <PrintButton label="พิมพ์ใบยืนยัน" />
        <Link className="btn small no-print" href={`/calendar?start=${b.checkIn}`}>ดูในผังห้อง</Link>
      </div>
      <Flash msg={msg} room={roomNo} />

      <div className="grid cols-2">
        <section className="card">
          <table>
            <tbody>
              <tr>
                <th>ห้อง</th>
                <td>
                  <RoomTag number={room.number} muted={room.status === "out_of_order"} />{" "}
                  <span>{room.type}</span>{" "}
                  <span className={`badge ${room.status}`}>{ROOM_STATUS_LABEL[room.status]}</span>
                </td>
              </tr>
              <tr><th>เข้า – ออก</th><td>{formatThaiDate(b.checkIn)} – {formatThaiDate(b.checkOut)}</td></tr>
              <tr><th>ยอดรวม</th><td>{nights(b)} คืน × {formatTHB(b.rate)} = <b>{formatTHB(bookingTotal(b))}</b></td></tr>
              <tr><th>ผู้เข้าพัก</th><td>{b.guests} คน</td></tr>
              <tr><th>เบอร์โทร / อีเมล</th><td>{b.contact || "-"}</td></tr>
              <tr><th>ช่องทาง</th><td>{formatSource(b.source)}</td></tr>
              {b.externalRef && <tr><th>หมายเลขการจองจากเว็บ</th><td><code>{b.externalRef}</code></td></tr>}
              <tr>
                <th>ใบเสร็จ</th>
                <td>
                  {existingReceipt ? (
                    <Link href={`/receipts/${existingReceipt.id}`}><b>{existingReceipt.receiptNo}</b> (ดู / พิมพ์)</Link>
                  ) : (
                    <span className="muted">ยังไม่ออกใบเสร็จ</span>
                  )}
                  {voidedReceipts.map((r) => (
                    <div key={r.id} className="muted small">
                      <Link href={`/receipts/${r.id}`}><s>{r.receiptNo}</s></Link> ยกเลิกแล้ว — {r.voidReason}
                    </div>
                  ))}
                </td>
              </tr>
              <tr><th>หมายเหตุ</th><td>{b.note || "-"}</td></tr>
              <tr><th>สร้างเมื่อ</th><td>{formatThaiDateTime(b.createdAt)}</td></tr>
              {b.checkedInAt && <tr><th>เช็คอินเมื่อ</th><td>{formatThaiDateTime(b.checkedInAt)}</td></tr>}
              {b.checkedOutAt && <tr><th>เช็คเอาท์เมื่อ</th><td>{formatThaiDateTime(b.checkedOutAt)}</td></tr>}
            </tbody>
          </table>

          {receiptOutdated && existingReceipt && (
            <div className="alert warn no-print" style={{ margin: "14px 20px 0" }}>
              การจองถูกแก้ไขหลังออกใบเสร็จ {existingReceipt.receiptNo} — ใบเสร็จยังแสดงข้อมูลตอนที่ออก
              ({existingReceipt.checkIn && existingReceipt.checkOut ? `${formatThaiDate(existingReceipt.checkIn)} – ${formatThaiDate(existingReceipt.checkOut)}, ` : ""}
              ยอด {formatTHB(existingReceipt.grandTotal)}) กรุณาตรวจสอบยอดเงินกับแขก
            </div>
          )}

          {occupant && (
            <div className="alert warn no-print" style={{ margin: "14px 20px 0" }}>
              ห้อง {room.number} ยังมีแขกเดิมพักอยู่ (<Link href={`/bookings/${occupant.id}`}>{occupant.guestName}</Link>) — กรุณาทำรายการเช็คเอาท์ให้แขกเดิมก่อน
            </div>
          )}

          <div className="actions detail-actions no-print" style={{ margin: "14px 20px 0" }}>
            {b.status === "confirmed" && (
              <ActionButton
                url={statusUrl}
                body={{ status: "checked_in" }}
                className={`btn ${checkInWarn ? "warn" : "primary"}`}
                flash="checked_in"
                room={room.number}
                goTo={self}
              >
                {occupant
                  ? "เช็คอิน (แขกเก่ายังไม่ออก)"
                  : room.status === "out_of_order"
                    ? "เช็คอิน (ห้องปิดซ่อม)"
                    : room.status === "clean"
                      ? "เช็คอิน"
                      : "เช็คอิน (ห้องยังไม่พร้อม)"}
              </ActionButton>
            )}
            {b.status === "checked_in" && (
              <ActionButton url={statusUrl} body={{ status: "checked_out" }} className="btn primary" flash="checked_out" room={room.number} goTo={self}>
                เช็คเอาท์
              </ActionButton>
            )}
            {editable && !edit && <Link className="btn" href={`${self}?edit=1`}>แก้ไข</Link>}
            {existingReceipt ? (
              <Link className="btn" href={`/receipts/${existingReceipt.id}`}>ดูใบเสร็จ ({existingReceipt.receiptNo})</Link>
            ) : canIssueReceipt && !showReceipt ? (
              <Link className="btn" href={`${self}?receipt=1`}>ออกใบเสร็จ</Link>
            ) : null}
            <span className="spacer" />
            {b.status === "confirmed" && existingReceipt && (
              <span className="muted small">ออกใบเสร็จแล้ว — ต้องให้ผู้จัดการยกเลิกใบเสร็จก่อนจึงยกเลิกการจองได้</span>
            )}
            {b.status === "confirmed" && !existingReceipt && (
              <ActionButton
                url={statusUrl}
                body={{ status: "cancelled" }}
                className="btn danger"
                confirm={`ยกเลิกการจองของ ${b.guestName} ห้อง ${room.number}? ยกเลิกแล้วกลับคืนไม่ได้`}
                flash="cancelled"
                room={room.number}
                goTo={self}
              >
                ยกเลิกการจอง
              </ActionButton>
            )}
          </div>
        </section>

        {editable && edit && (
          <section className="no-print">
            <h2>แก้ไขการจอง</h2>
            <BookingForm rooms={allRooms} booking={b} />
          </section>
        )}

        {canIssueReceipt && showReceipt && !edit && (
          <section className="no-print">
            <h2>ออกใบเสร็จรับเงิน</h2>
            <IssueReceiptForm booking={b} roomNumber={room.number} />
          </section>
        )}
      </div>

      {history.length > 0 && (
        <section className="card no-print" style={{ marginTop: 18 }}>
          <div className="card-head">
            <h2>ประวัติรายการนี้</h2>
            <span className="muted small">{history.length} กิจกรรม</span>
          </div>
          <table className="rtable">
            <thead>
              <tr>
                <th>เวลา</th>
                <th>ผู้ดำเนินการ</th>
                <th>กิจกรรม</th>
                <th>รายละเอียด</th>
              </tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.id}>
                  <td className="cell-head small muted" data-label="" style={{ whiteSpace: "nowrap" }}>
                    <span>{formatThaiDateTime(h.createdAt, "short")}</span>
                    <span className="badge checked_out mobile-only-badge" style={{ marginLeft: "auto" }}>
                      {AUDIT_ACTION_LABEL[h.action] ?? h.action}
                    </span>
                  </td>
                  <td data-label="ผู้ดำเนินการ"><b>{h.actorName}</b></td>
                  <td className="hide-on-mobile" data-label="กิจกรรม">
                    <span className="badge checked_out">{AUDIT_ACTION_LABEL[h.action] ?? h.action}</span>
                  </td>
                  <td className="small cell-note" data-label="รายละเอียด">{h.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
