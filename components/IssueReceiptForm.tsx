"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, ClientError, withFlash } from "@/lib/client";
import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABEL,
  bookingTotal,
  calculateReceiptAmounts,
  formatTHB,
  nights,
  parseReceiptInput,
  type Booking,
  type FieldErrors,
  type PaymentMethod,
  type Receipt,
} from "@/lib/logic";

export default function IssueReceiptForm({ booking, roomNumber }: { booking: Booking; roomNumber: string }) {
  const router = useRouter();
  const [payerName, setPayerName] = useState(booking.guestName);
  const [taxId, setTaxId] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [includeVat, setIncludeVat] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState("");
  const [pending, setPending] = useState(false);

  const stayNights = nights(booking);
  const total = bookingTotal(booking);
  const amounts = calculateReceiptAmounts(total, includeVat);

  function clearField(key: string) {
    const next = { ...errors, [key]: "" };
    setErrors(next);
    if (Object.values(next).every((m) => !m)) setFormError("");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    const body = { bookingId: booking.id, payerName, taxId, paymentMethod, includeVat };
    const checked = parseReceiptInput(body);
    if (!checked.ok) {
      setErrors(checked.errors);
      setFormError("กรุณาแก้ช่องที่แจ้งไว้");
      return;
    }
    setPending(true);
    try {
      const receipt = await api<Receipt>("POST", "/api/receipts", body);
      router.push(withFlash(`/receipts/${receipt.id}`, "receipt_issued", roomNumber));
      router.refresh();
    } catch (err) {
      if (err instanceof ClientError) {
        setFormError(err.message);
        setErrors(err.fields ?? {});
      } else {
        setFormError("ออกใบเสร็จไม่สำเร็จ กรุณาลองใหม่");
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="card form" noValidate>
      {formError && <div className="alert error" role="alert">{formError}</div>}

      <label>
        ชื่อผู้ชำระเงิน / ชื่อบนใบเสร็จ
        <input
          name="payerName"
          required
          value={payerName}
          onChange={(e) => {
            setPayerName(e.target.value);
            clearField("payerName");
          }}
          aria-invalid={!!errors.payerName}
        />
        {errors.payerName && <span className="field-error">{errors.payerName}</span>}
      </label>

      <div className="row2">
        <label>
          วิธีชำระเงิน
          <select
            name="paymentMethod"
            value={paymentMethod}
            onChange={(e) => {
              setPaymentMethod(e.target.value as PaymentMethod);
              clearField("paymentMethod");
            }}
            aria-invalid={!!errors.paymentMethod}
          >
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>{PAYMENT_METHOD_LABEL[m]}</option>
            ))}
          </select>
          {errors.paymentMethod && <span className="field-error">{errors.paymentMethod}</span>}
        </label>

        <label>
          เลขประจำตัวผู้เสียภาษี <span className="muted">(ไม่บังคับ)</span>
          <input
            name="taxId"
            value={taxId}
            onChange={(e) => {
              setTaxId(e.target.value);
              clearField("taxId");
            }}
            placeholder="เช่น 0105551234567"
            aria-invalid={!!errors.taxId}
          />
          {errors.taxId && <span className="field-error">{errors.taxId}</span>}
        </label>
      </div>

      <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
        <input
          type="checkbox"
          name="includeVat"
          checked={includeVat}
          onChange={(e) => setIncludeVat(e.target.checked)}
          style={{ width: 18, height: 18, minHeight: 18 }}
        />
        <span>แสดงรายละเอียดภาษีมูลค่าเพิ่ม 7% (แยกออกจากราคาห้องพัก)</span>
      </label>

      <div className="summary">
        <span>
          {stayNights} คืน × {formatTHB(booking.rate)}
          {includeVat ? ` (ก่อน VAT ${formatTHB(amounts.subtotal)} + VAT ${formatTHB(amounts.vatAmount)})` : ""}
        </span>
        <span>ยอดสุทธิ <b>{formatTHB(amounts.grandTotal)}</b></span>
      </div>

      <div className="actions">
        <button className="btn primary" disabled={pending}>
          {pending ? "กำลังออกใบเสร็จ…" : "ยืนยันออกใบเสร็จ"}
        </button>
        <Link href={`/bookings/${booking.id}`} className="btn">ยกเลิก</Link>
      </div>
    </form>
  );
}
