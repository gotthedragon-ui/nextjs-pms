"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[ui] unexpected page error", error);
  }, [error]);

  return (
    <div className="card" style={{ maxWidth: 540, margin: "40px auto", textAlign: "center" }}>
      <h1>เกิดข้อผิดพลาดชั่วคราว</h1>
      <p className="muted">
        ไม่สามารถแสดงข้อมูลหน้านี้ได้ในขณะนี้ กรุณาลองโหลดใหม่อีกครั้ง หากยังพบปัญหาให้ตรวจสอบการเชื่อมต่อฐานข้อมูล
      </p>
      <div className="actions" style={{ justifyContent: "center", marginTop: 18 }}>
        <button type="button" className="btn primary" onClick={() => reset()}>
          ลองใหม่อีกครั้ง
        </button>
        <Link href="/" className="btn">กลับหน้าแรก</Link>
      </div>
    </div>
  );
}
