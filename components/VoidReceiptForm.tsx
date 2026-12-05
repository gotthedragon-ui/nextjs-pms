"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, ClientError, withFlash } from "@/lib/client";

/** Manager only: void an issued receipt with a reason (refund / wrong payer / booking changed after payment). */
export default function VoidReceiptForm({ receiptId, receiptNo }: { receiptId: number; receiptNo: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!reason.trim()) {
      setError("กรุณาระบุเหตุผลที่ยกเลิกใบเสร็จ");
      return;
    }
    if (!window.confirm(`ยกเลิกใบเสร็จ ${receiptNo}? เลขที่นี้จะไม่ถูกนำกลับมาใช้อีก และยกเลิกกลับคืนไม่ได้`)) return;
    setPending(true);
    try {
      await api("POST", `/api/receipts/${receiptId}/void`, { reason: reason.trim() });
      router.push(withFlash(`/receipts/${receiptId}`, "receipt_voided"));
      router.refresh();
    } catch (err) {
      setError(err instanceof ClientError ? (err.fields?.reason ?? err.message) : "เกิดข้อผิดพลาด กรุณาลองใหม่");
    } finally {
      setPending(false);
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn danger" onClick={() => setOpen(true)}>
        ยกเลิกใบเสร็จ
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="card form" noValidate style={{ marginTop: 14 }}>
      <h2>ยกเลิกใบเสร็จ {receiptNo}</h2>
      <p className="muted small">
        ใช้เมื่อคืนเงินแขก ออกชื่อผิด หรือแก้การจองหลังรับเงิน — ใบเสร็จจะยังอยู่ในระบบโดยมีตราว่า &quot;ยกเลิก&quot;
        จากนั้นจึงออกใบใหม่หรือยกเลิกการจองได้
      </p>
      {error && <div className="alert error" role="alert">{error}</div>}
      <label>
        เหตุผล
        <textarea
          name="reason"
          rows={2}
          maxLength={200}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="เช่น แขกยกเลิกห้องและคืนเงินแล้ว"
          aria-invalid={!!error}
        />
      </label>
      <div className="actions">
        <button className="btn danger" disabled={pending}>{pending ? "กำลังบันทึก…" : "ยืนยันยกเลิกใบเสร็จ"}</button>
        <button type="button" className="btn" onClick={() => setOpen(false)} disabled={pending}>ปิด</button>
      </div>
    </form>
  );
}
