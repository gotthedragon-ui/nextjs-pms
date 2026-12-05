"use client";

import { useEffect, useState } from "react";
import RoomTag from "@/components/RoomTag";
import { api, ClientError } from "@/lib/client";
import {
  MAX_GUESTS,
  addDays,
  diffDays,
  formatBookingRef,
  formatTHB,
  formatThaiDate,
  isValidISODate,
  parsePublicBookingInput,
  thaiBahtText,
  validateDates,
  type Booking,
  type FieldErrors,
} from "@/lib/logic";

interface RoomTypeOption {
  type: string;
  availableCount: number;
  rate: number;
  nights: number;
  total: number;
}

interface ConfirmedBooking extends Booking {
  nights: number;
  total: number;
}

const TYPE_DESCRIPTIONS: Record<string, string> = {
  Standard: "ห้องพักมาตรฐาน เตียงเดี่ยว/เตียงคู่ Wi-Fi ความเร็วสูง เหมาะสำหรับ 1–2 ท่าน",
  Deluxe: "ห้องพักขนาดกว้างขวางพร้อมระเบียงและมุมพักผ่อน เหมาะสำหรับคู่รักหรือครอบครัวเล็ก",
  Suite: "ห้องสวีทพื้นที่แยกสัดส่วน ห้องนั่งเล่นส่วนตัว วิวสวยที่สุดของโรงแรม",
};

export default function PublicBookingPortal({ initialCheckIn, initialCheckOut, initialTypes }: {
  initialCheckIn: string;
  initialCheckOut: string;
  initialTypes: RoomTypeOption[];
}) {
  const [checkIn, setCheckIn] = useState(initialCheckIn);
  const [checkOut, setCheckOut] = useState(initialCheckOut);
  const [guests, setGuests] = useState("2");
  const [types, setTypes] = useState<RoomTypeOption[]>(initialTypes);
  const [loadingAvail, setLoadingAvail] = useState(false);
  const [availError, setAvailError] = useState("");

  const [selectedType, setSelectedType] = useState(initialTypes[0]?.type ?? "");
  const [guestName, setGuestName] = useState("");
  const [contact, setContact] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState("");
  const [pending, setPending] = useState(false);
  const [confirmed, setConfirmed] = useState<ConfirmedBooking | null>(null);

  useEffect(() => {
    const valid =
      isValidISODate(checkIn) &&
      isValidISODate(checkOut) &&
      Number(checkIn.slice(0, 4)) >= 1900 &&
      Number(checkOut.slice(0, 4)) >= 1900 &&
      Object.keys(validateDates(checkIn, checkOut)).length === 0;
    if (!valid) {
      setAvailError(Object.values(validateDates(checkIn, checkOut)).join(" · ") || "กรุณาเลือกวันเข้า-ออกให้ถูกต้อง");
      setTypes([]);
      return;
    }
    let live = true;
    const timer = window.setTimeout(() => {
      setLoadingAvail(true);
      setAvailError("");
      api<RoomTypeOption[]>("GET", `/api/public/availability?checkIn=${checkIn}&checkOut=${checkOut}`)
        .then((list) => {
          if (!live) return;
          setTypes(list);
          setSelectedType((prev) => (list.some((x) => x.type === prev) ? prev : (list[0]?.type ?? "")));
        })
        .catch((err) => {
          if (!live) return;
          setAvailError(err instanceof Error ? err.message : "ตรวจสอบห้องว่างไม่สำเร็จ");
          setTypes([]);
        })
        .finally(() => {
          if (live) setLoadingAvail(false);
        });
    }, 200);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [checkIn, checkOut]);

  function clearField(key: string) {
    const next = { ...errors, [key]: "" };
    setErrors(next);
    if (Object.values(next).every((m) => !m)) setFormError("");
  }

  // Hidden from people (off-screen, not focusable); bots that fill every field reveal themselves.
  const [honeypot, setHoneypot] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    const body = { roomType: selectedType, guestName, contact, guests: Number(guests), checkIn, checkOut, note, website: honeypot };
    const checked = parsePublicBookingInput(body);
    if (!checked.ok) {
      setErrors(checked.errors);
      setFormError("กรุณากรอกข้อมูลในช่องที่แจ้งไว้ให้ครบถ้วน");
      return;
    }
    setPending(true);
    try {
      const saved = await api<ConfirmedBooking>("POST", "/api/public/bookings", body);
      setConfirmed(saved);
    } catch (err) {
      if (err instanceof ClientError) {
        setFormError(err.message);
        setErrors(err.fields ?? {});
      } else {
        setFormError("ไม่สามารถยืนยันการจองได้ กรุณาลองใหม่");
      }
    } finally {
      setPending(false);
    }
  }

  const chosen = types.find((t) => t.type === selectedType);
  const stayNights = isValidISODate(checkIn) && isValidISODate(checkOut) ? Math.max(0, diffDays(checkIn, checkOut)) : 0;

  if (confirmed) {
    return (
      <section className="card" style={{ maxWidth: 680, margin: "0 auto" }}>
        <div className="print-only print-letterhead">
          <div>
            <div className="receipt-hotel">BUTIK HOTEL</div>
            <div className="muted small">ใบยืนยันการจองห้องพักโดยตรง</div>
          </div>
          <div style={{ textAlign: "right", fontWeight: 700 }}>{formatBookingRef(confirmed.id)}</div>
        </div>
        <div className="alert ok no-print" role="status">
          ยืนยันการจองสำเร็จ! กรุณาเก็บเลขที่การจองไว้แสดงที่เคาน์เตอร์วันเช็คอิน
        </div>
        <div className="toolbar" style={{ marginBottom: 14 }}>
          <RoomTag number={confirmed.roomNumber} size="lg" />
          <div>
            <h2 style={{ margin: 0 }}>รหัสการจอง {formatBookingRef(confirmed.id)}</h2>
            <div className="muted small">จองตรงผ่านเว็บไซต์โรงแรม</div>
          </div>
        </div>
        <div className="receipt-table">
          <table>
            <tbody>
              <tr><th>ชื่อผู้เข้าพัก</th><td><b>{confirmed.guestName}</b></td></tr>
              <tr><th>ติดต่อ</th><td>{confirmed.contact}</td></tr>
              <tr><th>ช่วงเข้าพัก</th><td>{formatThaiDate(confirmed.checkIn)} – {formatThaiDate(confirmed.checkOut)} ({confirmed.nights} คืน)</td></tr>
              <tr><th>จำนวนผู้เข้าพัก</th><td>{confirmed.guests} คน</td></tr>
              <tr>
                <th>ยอดชำระวันเช็คอิน</th>
                <td>
                  {confirmed.nights} คืน × {formatTHB(confirmed.rate)} = <b>{formatTHB(confirmed.total)}</b>
                  <div className="muted small">({thaiBahtText(confirmed.total)})</div>
                </td>
              </tr>
              {confirmed.note && <tr><th>คำขอพิเศษ</th><td>{confirmed.note}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="actions no-print" style={{ marginTop: 18 }}>
          <button type="button" className="btn primary" onClick={() => window.print()}>
            พิมพ์ใบยืนยันการจอง
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setConfirmed(null);
              setGuestName("");
              setContact("");
              setNote("");
            }}
          >
            จองห้องเพิ่ม
          </button>
        </div>
      </section>
    );
  }

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <section className="card">
        <div className="actions" style={{ marginBottom: 12 }}>
          <span className="step-badge">1</span>
          <h2 style={{ margin: 0 }}>เลือกวันเข้าพักและจำนวนผู้เข้าพัก</h2>
        </div>
        <div className="toolbar filter-bar" style={{ marginBottom: 0, alignItems: "flex-end" }}>
          <label className="stack" htmlFor="book-checkin">
            วันเข้าพัก (เช็คอิน)
            <input
              id="book-checkin"
              name="checkIn"
              type="date"
              value={checkIn}
              onChange={(e) => {
                const next = e.target.value;
                setCheckIn(next);
                if (isValidISODate(next) && Number(next.slice(0, 4)) >= 1900 && isValidISODate(checkOut) && next >= checkOut) {
                  setCheckOut(addDays(next, 1));
                }
              }}
            />
          </label>
          <label className="stack" htmlFor="book-checkout">
            วันออก (เช็คเอาท์)
            <input id="book-checkout" name="checkOut" type="date" value={checkOut} min={checkIn || undefined} onChange={(e) => setCheckOut(e.target.value)} />
          </label>
          <label className="stack span-full" htmlFor="book-guests">
            ผู้เข้าพัก
            <input id="book-guests" name="guests" className="guests-input" type="number" min={1} max={MAX_GUESTS} value={guests} onChange={(e) => setGuests(e.target.value)} />
          </label>
          <span className="spacer" />
          {stayNights > 0 && !availError && (
            <span className="muted span-full">
              {formatThaiDate(checkIn)} – {formatThaiDate(checkOut)} · <b>{stayNights} คืน</b>
            </span>
          )}
        </div>
      </section>

      {availError ? (
        <div className="alert error" role="alert">{availError}</div>
      ) : (
        <section>
          <div className="actions" style={{ marginBottom: 12 }}>
            <span className="step-badge">2</span>
            <h2 style={{ margin: 0 }}>
              เลือกประเภทห้องที่ว่าง {loadingAvail && <span className="muted small">(กำลังตรวจสอบ…)</span>}
            </h2>
          </div>
          {types.length === 0 ? (
            <div className="card empty">
              ขออภัย ไม่มีห้องว่างในช่วงวันที่เลือก · กรุณาลองเปลี่ยนวันเช็คอินหรือเช็คเอาท์
            </div>
          ) : (
            <div className="room-type-grid">
              {types.map((t) => {
                const active = selectedType === t.type;
                return (
                  <button
                    key={t.type}
                    type="button"
                    className={`card room-type-card ${active ? "selected" : ""}`}
                    onClick={() => {
                      setSelectedType(t.type);
                      clearField("roomType");
                    }}
                  >
                    <div className="actions" style={{ justifyContent: "space-between", width: "100%" }}>
                      <b style={{ fontSize: 18 }}>{t.type}</b>
                      <div className="actions" style={{ gap: 6 }}>
                        {active && <span className="badge confirmed">เลือกอยู่ ✓</span>}
                        <span className="badge clean">ว่าง {t.availableCount} ห้อง</span>
                      </div>
                    </div>
                    <p className="muted small" style={{ margin: "6px 0 12px", textAlign: "left" }}>
                      {TYPE_DESCRIPTIONS[t.type] ?? "ห้องพักพร้อมสิ่งอำนวยความสะดวกครบครัน"}
                    </p>
                    <div className="actions" style={{ justifyContent: "space-between", width: "100%", marginTop: "auto" }}>
                      <span className="muted small">{formatTHB(t.rate)} / คืน</span>
                      <span style={{ fontWeight: 700, fontSize: 17, color: "var(--brand)" }}>
                        รวม {formatTHB(t.total)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {chosen && (
        <section className="card">
          <div className="actions" style={{ marginBottom: 14 }}>
            <span className="step-badge">3</span>
            <h2 style={{ margin: 0 }}>กรอกข้อมูลผู้เข้าพัก — ห้อง {chosen.type}</h2>
          </div>
          <form onSubmit={submit} className="form" noValidate>
            <input
              type="text"
              name="website"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              style={{ position: "absolute", left: "-10000px", width: 1, height: 1, opacity: 0 }}
            />
            {formError && <div className="alert error" role="alert">{formError}</div>}

            <div className="row2">
              <label htmlFor="book-guest-name">
                ชื่อ-นามสกุลผู้เข้าพัก
                <input
                  id="book-guest-name"
                  name="guestName"
                  required
                  value={guestName}
                  onChange={(e) => { setGuestName(e.target.value); clearField("guestName"); }}
                  placeholder="เช่น สมชาย ใจดี"
                  aria-invalid={!!errors.guestName}
                />
                {errors.guestName && <span className="field-error">{errors.guestName}</span>}
              </label>
              <label htmlFor="book-contact">
                เบอร์โทร หรือ อีเมล (สำหรับยืนยันการจอง)
                <input
                  id="book-contact"
                  name="contact"
                  required
                  value={contact}
                  onChange={(e) => { setContact(e.target.value); clearField("contact"); }}
                  placeholder="081-234-5678 หรือ email@example.com"
                  aria-invalid={!!errors.contact}
                />
                {errors.contact && <span className="field-error">{errors.contact}</span>}
              </label>
            </div>

            <label htmlFor="book-note">
              คำขอพิเศษ / หมายเหตุ <span className="muted">(ไม่บังคับ)</span>
              <textarea
                id="book-note"
                name="note"
                rows={2}
                value={note}
                onChange={(e) => { setNote(e.target.value); clearField("note"); }}
                placeholder="เช่น ขอเตียงเสริม, เช็คอินหลัง 20:00 น."
                aria-invalid={!!errors.note}
              />
              {errors.note && <span className="field-error">{errors.note}</span>}
            </label>

            <div className="summary">
              <span>
                ห้อง {chosen.type} · {chosen.nights} คืน × {formatTHB(chosen.rate)}
              </span>
              <span>รวม <b>{formatTHB(chosen.total)}</b></span>
            </div>

            <p className="muted small" style={{ margin: 0 }}>
              ไม่ต้องจ่ายเงินล่วงหน้าหรือกรอกบัตรเครดิต ชำระค่าห้องที่เคาน์เตอร์ในวันเข้าพักได้เลย ระบบจะล็อกห้องว่างให้ทันทีที่กดยืนยัน
            </p>

            <div>
              <button className="btn primary big guest-submit-btn" disabled={pending} style={{ maxWidth: 320 }}>
                {pending ? "กำลังยืนยันการจอง…" : "ยืนยันการจองห้องพัก"}
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
