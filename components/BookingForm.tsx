"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ClientError, withFlash } from "@/lib/client";
import {
  MAX_GUESTS,
  SOURCES,
  addDays,
  diffDays,
  formatSource,
  formatTHB,
  isValidISODate,
  parseBookingInput,
  todayInBangkok,
  validateDates,
  type Booking,
  type FieldErrors,
  type Room,
} from "@/lib/logic";

interface Props {
  rooms: Room[];
  /** Present when editing. */
  booking?: Booking;
  initial?: Partial<Record<"roomId" | "checkIn" | "checkOut", string>>;
}

/**
 * Create / edit a booking. Validates with the same rules the API uses (lib/logic.ts) before sending,
 * then shows whatever the API answers (e.g. a double booking made by someone else a second ago).
 */
export default function BookingForm({ rooms, booking, initial = {} }: Props) {
  const router = useRouter();
  const editing = !!booking;
  const inHouse = booking?.status === "checked_in";
  const rateOf = (id: string) => rooms.find((r) => String(r.id) === id)?.rate;

  const [v, setV] = useState(() => {
    const roomId = booking ? String(booking.roomId) : initial.roomId ?? "";
    return {
      roomId,
      checkIn: booking?.checkIn ?? initial.checkIn ?? "",
      checkOut: booking?.checkOut ?? initial.checkOut ?? "",
      guestName: booking?.guestName ?? "",
      contact: booking?.contact ?? "",
      guests: String(booking?.guests ?? 2),
      rate: String(booking?.rate ?? rateOf(roomId) ?? ""),
      source: booking?.source ?? "walk-in",
      note: booking?.note ?? "",
    };
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState("");
  const [pending, setPending] = useState(false);
  const [freeIds, setFreeIds] = useState<Set<number> | null>(null);

  function clearFieldErrors(...keys: string[]) {
    const next = { ...errors };
    for (const key of keys) next[key] = "";
    setErrors(next);
    if (Object.values(next).every((m) => !m)) setFormError("");
  }

  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => {
    const value = e.target.value;
    setV((p) => {
      if (k === "checkIn" && isValidISODate(value) && Number(value.slice(0, 4)) >= 1900 && isValidISODate(p.checkOut) && value >= p.checkOut) {
        return { ...p, checkIn: value, checkOut: addDays(value, 1) };
      }
      return { ...p, [k]: value };
    });
    clearFieldErrors(k, ...(k === "checkIn" ? ["checkOut"] : []));
  };

  // Mark rooms that are taken for the chosen dates (the API still has the final say on save).
  useEffect(() => {
    const validRange =
      isValidISODate(v.checkIn) &&
      isValidISODate(v.checkOut) &&
      Number(v.checkIn.slice(0, 4)) >= 1900 &&
      Number(v.checkOut.slice(0, 4)) >= 1900 &&
      Object.keys(validateDates(v.checkIn, v.checkOut)).length === 0;
    if (!validRange) {
      setFreeIds(null);
      return;
    }
    let live = true;
    const exclude = booking ? `&excludeBookingId=${booking.id}` : "";
    const timer = window.setTimeout(() => {
      api<Room[]>("GET", `/api/rooms/available?checkIn=${v.checkIn}&checkOut=${v.checkOut}${exclude}`)
        .then((free) => live && setFreeIds(new Set(free.map((r) => r.id))))
        .catch(() => live && setFreeIds(null));
    }, 200);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [v.checkIn, v.checkOut, booking]);

  const n = isValidISODate(v.checkIn) && isValidISODate(v.checkOut) ? diffDays(v.checkIn, v.checkOut) : 0;
  const effectiveRate = v.rate !== "" ? Number(v.rate) : (rateOf(v.roomId) ?? 0);
  const total = n > 0 && Number.isFinite(effectiveRate) ? n * effectiveRate : 0;
  const isTaken = (id: number) => freeIds !== null && !freeIds.has(id);
  const selectedRoom = rooms.find((r) => String(r.id) === v.roomId);
  const dirtyTodayHint = selectedRoom?.status === "dirty" && v.checkIn === todayInBangkok();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    const body = { ...v, roomId: Number(v.roomId), guests: Number(v.guests), rate: v.rate === "" ? undefined : Number(v.rate) };
    const check = parseBookingInput(body);
    if (!check.ok) {
      setErrors(check.errors);
      setFormError("กรุณาแก้ช่องที่แจ้งไว้");
      return;
    }
    setPending(true);
    try {
      const saved = await api<Booking>(editing ? "PATCH" : "POST", editing ? `/api/bookings/${booking!.id}` : "/api/bookings", body);
      router.push(withFlash(`/bookings/${saved.id}`, "saved", saved.roomNumber));
      router.refresh();
    } catch (err) {
      if (err instanceof ClientError) {
        setFormError(err.message);
        setErrors(err.fields ?? {});
      } else setFormError("เกิดข้อผิดพลาด กรุณาลองใหม่");
    } finally {
      setPending(false);
    }
  }

  const err = (k: string) => errors[k] && <span className="field-error">{errors[k]}</span>;

  return (
    <form onSubmit={submit} className="card form" noValidate>
      {formError && <div className="alert error" role="alert">{formError}</div>}

      <div className="row2">
        <label>
          เช็คอิน
          <input type="date" name="checkIn" required value={v.checkIn} onChange={set("checkIn")} disabled={inHouse} aria-invalid={!!errors.checkIn} />
          {err("checkIn")}
        </label>
        <label>
          เช็คเอาท์
          <input type="date" name="checkOut" required value={v.checkOut} min={v.checkIn || undefined} onChange={set("checkOut")} aria-invalid={!!errors.checkOut} />
          {err("checkOut")}
        </label>
      </div>

      <label>
        ห้อง {freeIds && <span className="muted">· ว่าง {freeIds.size} ห้องในช่วงนี้</span>}
        <select
          name="roomId"
          value={v.roomId}
          required
          disabled={inHouse}
          aria-invalid={!!errors.roomId}
          onChange={(e) => {
            const id = e.target.value;
            setV((p) => ({ ...p, roomId: id, rate: String(rateOf(id) ?? p.rate) }));
            clearFieldErrors("roomId");
          }}
        >
          <option value="">— เลือกห้อง —</option>
          {rooms.map((r) => {
            const ooo = r.status === "out_of_order" && !(editing && r.id === booking!.roomId);
            const taken = !ooo && isTaken(r.id);
            return (
              <option key={r.id} value={r.id} disabled={taken || ooo}>
                {r.number} · {r.type} · {formatTHB(r.rate)}
                {r.status === "out_of_order" ? " — ปิดซ่อม" : taken ? " — ไม่ว่าง" : ""}
              </option>
            );
          })}
        </select>
        {err("roomId")}
        {inHouse && <span className="muted">แขกเช็คอินแล้ว เปลี่ยนห้องหรือวันเช็คอินไม่ได้</span>}
        {dirtyTodayHint && <span className="muted">หมายเหตุ: ห้องนี้รอทำความสะอาดอยู่ (ยังจองได้ แต่อาจต้องแจ้งแม่บ้านก่อนเช็คอิน)</span>}
      </label>

      <div className="row2">
        <label>
          ชื่อแขก
          <input name="guestName" required value={v.guestName} onChange={set("guestName")} autoComplete="off" aria-invalid={!!errors.guestName} />
          {err("guestName")}
        </label>
        <label>
          เบอร์โทร / อีเมล
          <input name="contact" value={v.contact} onChange={set("contact")} autoComplete="off" placeholder="081-234-5678" aria-invalid={!!errors.contact} />
          {err("contact")}
        </label>
      </div>

      <div className="row2">
        <label>
          จำนวนผู้เข้าพัก
          <input name="guests" type="number" min={1} max={MAX_GUESTS} required value={v.guests} onChange={set("guests")} aria-invalid={!!errors.guests} />
          {err("guests")}
        </label>
        <label>
          ช่องทางการจอง
          <select name="source" value={v.source} onChange={set("source")}>
            {SOURCES.map((s) => (
              <option key={s} value={s}>{formatSource(s)}</option>
            ))}
          </select>
        </label>
      </div>

      <label>
        ราคาต่อคืน (บาท) <span className="muted">— ดึงตามราคาห้องอัตโนมัติ แก้ได้หากมีส่วนลดหรือจองผ่าน Agoda / Booking</span>
        <input name="rate" type="number" min={0} step={1} value={v.rate} onChange={set("rate")} aria-invalid={!!errors.rate} />
        {err("rate")}
      </label>

      <label>
        หมายเหตุ
        <textarea name="note" rows={2} value={v.note} onChange={set("note")} placeholder="เช่น ขอเตียงเสริม" aria-invalid={!!errors.note} />
        {err("note")}
      </label>

      <div className="summary">
        {n > 0 ? (
          <>
            <span>{n} คืน × {formatTHB(effectiveRate)}</span>
            <span>รวม <b>{formatTHB(total)}</b></span>
          </>
        ) : (
          <span className="muted">เลือกวันเข้า-ออกเพื่อดูยอดรวม</span>
        )}
      </div>

      <div className="actions">
        <button className="btn primary" disabled={pending}>
          {pending ? "กำลังบันทึก…" : editing ? "บันทึกการแก้ไข" : "บันทึกการจอง"}
        </button>
        <Link href={editing ? `/bookings/${booking!.id}` : "/bookings"} className="btn">
          ยกเลิก
        </Link>
      </div>
    </form>
  );
}
