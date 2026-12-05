import Link from "next/link";
import { notFound } from "next/navigation";
import Flash from "@/components/Flash";
import PrintButton from "@/components/PrintButton";
import RoomTag from "@/components/RoomTag";
import VoidReceiptForm from "@/components/VoidReceiptForm";
import { requirePageUser } from "@/lib/auth";
import { ApiError } from "@/lib/errors";
import { PAYMENT_METHOD_LABEL, formatBookingRef, formatTHB, formatThaiDate, formatThaiDateTime, thaiBahtText, type Receipt } from "@/lib/logic";
import { getReceipt } from "@/lib/service";

export const dynamic = "force-dynamic";

export default async function ReceiptDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ msg?: string; room?: string }>;
}) {
  const { id } = await params;
  const user = await requirePageUser(["manager", "reception"], `/receipts/${id}`);
  const { msg, room } = await searchParams;
  if (!/^\d+$/.test(id)) notFound();
  const numericId = Number(id);
  if (!Number.isSafeInteger(numericId) || numericId <= 0) notFound();

  let rc: Receipt;
  try {
    rc = await getReceipt(numericId);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }

  return (
    <>
      <div className="toolbar no-print">
        <Link className="btn small" href="/receipts">← ใบเสร็จทั้งหมด</Link>
        <Link className="btn small" href={`/bookings/${rc.bookingId}`}>ดูรายละเอียดการจอง</Link>
        <span className="spacer" />
        <PrintButton label="พิมพ์ / บันทึก PDF" />
      </div>
      <Flash msg={msg} room={room} />

      {rc.voidedAt && (
        <div className="alert error" role="status">
          ใบเสร็จนี้ถูกยกเลิกแล้วเมื่อ {formatThaiDateTime(rc.voidedAt)} โดย {rc.voidedBy} — เหตุผล: {rc.voidReason}
        </div>
      )}

      <article className="card receipt-doc">
        <div className="receipt-head">
          <div>
            <div className="receipt-hotel">BUTIK HOTEL</div>
            <div className="muted small">โรงแรมบูติก 30 ห้อง · เอกสารออกโดยระบบจัดการห้องพัก</div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div className="receipt-title">
              {rc.includeVat ? "ใบเสร็จรับเงิน / ใบกำกับภาษีอย่างย่อ" : "ใบเสร็จรับเงิน"}
              {rc.voidedAt && <span className="badge cancelled" style={{ marginLeft: 8 }}>ยกเลิก (VOID)</span>}
            </div>
            <div style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>เลขที่ {rc.receiptNo}</div>
            <div className="muted small">วันที่ออก: {formatThaiDateTime(rc.issuedAt, "long")}</div>
          </div>
        </div>

        <div className="receipt-meta">
          <div>
            <div className="muted small">ได้รับเงินจาก</div>
            <div><b>{rc.payerName}</b></div>
            {rc.taxId && <div className="muted small">เลขประจำตัวผู้เสียภาษี: {rc.taxId}</div>}
          </div>
          <div>
            <div className="muted small">ข้อมูลการเข้าพัก</div>
            <div>ผู้เข้าพัก: {rc.guestName} · รหัสการจอง {formatBookingRef(rc.bookingId)}</div>
            <div className="muted small">วิธีชำระเงิน: {PAYMENT_METHOD_LABEL[rc.paymentMethod]}</div>
          </div>
        </div>

        <div className="receipt-table">
          <table>
            <thead>
              <tr>
                <th>รายการ</th>
                <th className="num">จำนวนคืน</th>
                <th className="num">ราคาต่อคืน</th>
                <th className="num">จำนวนเงิน</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <div className="actions" style={{ gap: 8 }}>
                    <RoomTag number={rc.roomNumber} />
                    <span>ค่าห้องพัก {rc.roomType}</span>
                  </div>
                  {rc.checkIn && rc.checkOut && (
                    <div className="muted small" style={{ marginTop: 4 }}>
                      เข้าพัก {formatThaiDate(rc.checkIn)} – เช็คเอาท์ {formatThaiDate(rc.checkOut)}
                    </div>
                  )}
                </td>
                <td className="num">{rc.nights}</td>
                <td className="num">{formatTHB(rc.rate)}</td>
                <td className="num"><b>{formatTHB(rc.grandTotal)}</b></td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="receipt-totals">
          {rc.includeVat && (
            <>
              <div className="receipt-total-row">
                <span className="muted">มูลค่าก่อนภาษีมูลค่าเพิ่ม</span>
                <span className="num">{formatTHB(rc.subtotal)}</span>
              </div>
              <div className="receipt-total-row">
                <span className="muted">ภาษีมูลค่าเพิ่ม 7%</span>
                <span className="num">{formatTHB(rc.vatAmount)}</span>
              </div>
            </>
          )}
          <div className="receipt-total-row grand">
            <span>ยอดชำระสุทธิ</span>
            <span className="num">{formatTHB(rc.grandTotal)}</span>
          </div>
          <div className="receipt-words">({thaiBahtText(rc.grandTotal)})</div>
        </div>

        <div className="receipt-footer">
          <div>
            <div className="receipt-sig-line" />
            <div className="muted small">ผู้รับเงิน / พนักงานต้อนรับ</div>
          </div>
          <div className="muted small" style={{ textAlign: "right" }}>
            ขอบคุณที่ใช้บริการ BUTIK HOTEL
          </div>
        </div>
      </article>

      {user.role === "manager" && !rc.voidedAt && (
        <div className="no-print" style={{ marginTop: 14 }}>
          <VoidReceiptForm receiptId={rc.id} receiptNo={rc.receiptNo} />
        </div>
      )}
    </>
  );
}
