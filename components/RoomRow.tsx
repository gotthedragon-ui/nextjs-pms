"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, ClientError, withFlash } from "@/lib/client";
import { ROOM_TYPES, parseRoomInput, type FieldErrors } from "@/lib/logic";

const DEFAULT_RATES = new Set<string>(ROOM_TYPES.map((t) => String(t.rate)));

/** Edits one room (PATCH /api/rooms/:id) or, with no id, adds a room (POST /api/rooms). */
export default function RoomRow({ id, number = "", type = "Standard", rate = 1200 }: { id?: number; number?: string; type?: string; rate?: number }) {
  const router = useRouter();
  const [v, setV] = useState({ number, type, rate: String(rate) });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const dirty = !id || v.number !== number || v.type !== type || v.rate !== String(rate);

  function clearErr(field?: string) {
    setError("");
    if (field) setErrors((p) => ({ ...p, [field]: "" }));
  }

  async function save() {
    setError("");
    const check = parseRoomInput(v);
    if (!check.ok) return setErrors(check.errors);
    setErrors({});
    setPending(true);
    try {
      await api(id ? "PATCH" : "POST", id ? `/api/rooms/${id}` : "/api/rooms", { ...v, rate: Number(v.rate) });
      router.push(withFlash("/rooms", id ? "room_saved" : "room_added", v.number.trim()));
      if (!id) setV({ number: "", type, rate: String(rate) });
      else setV((p) => ({ number: p.number.trim(), type: p.type.trim(), rate: String(Number(p.rate)) }));
      router.refresh();
    } catch (e) {
      if (e instanceof ClientError) {
        setError(e.message);
        setErrors(e.fields ?? {});
      } else {
        setError("เกิดข้อผิดพลาด กรุณาลองใหม่");
      }
    } finally {
      setPending(false);
    }
  }

  async function remove() {
    if (!id || !window.confirm(`ลบห้อง ${number}? ลบแล้วกลับคืนไม่ได้`)) return;
    setError("");
    setPending(true);
    try {
      await api("DELETE", `/api/rooms/${id}`);
      router.push(withFlash("/rooms", "room_deleted", number));
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "ลบไม่สำเร็จ");
    } finally {
      setPending(false);
    }
  }

  const fieldMsgs = [errors.number, errors.type, errors.rate].filter(Boolean);
  const msg = fieldMsgs.length > 0 ? fieldMsgs.join(" · ") : error;

  const prefix = id ? `room-${id}` : "room-new";

  return (
    <div className="toolbar room-editor" style={{ margin: 0 }}>
      <input
        id={`${prefix}-number`}
        name="number"
        className="re-num"
        value={v.number}
        onChange={(e) => {
          setV({ ...v, number: e.target.value });
          clearErr("number");
        }}
        placeholder="เลขห้อง"
        aria-label="เลขห้อง"
        aria-invalid={!!errors.number}
      />
      <input
        id={`${prefix}-type`}
        name="type"
        className="re-type"
        value={v.type}
        onChange={(e) => {
          const nextType = e.target.value;
          const preset = !id ? ROOM_TYPES.find((t) => t.type.toLowerCase() === nextType.trim().toLowerCase()) : undefined;
          const nextRate = preset && DEFAULT_RATES.has(v.rate) ? String(preset.rate) : v.rate;
          setV({ ...v, type: nextType, rate: nextRate });
          clearErr("type");
        }}
        placeholder="ประเภท"
        aria-label="ประเภทห้อง"
        aria-invalid={!!errors.type}
        list="room-types"
      />
      <input
        id={`${prefix}-rate`}
        name="rate"
        className="re-rate"
        value={v.rate}
        onChange={(e) => {
          setV({ ...v, rate: e.target.value });
          clearErr("rate");
        }}
        type="number"
        min={0}
        placeholder="ราคาต่อคืน"
        aria-label="ราคาต่อคืน"
        aria-invalid={!!errors.rate}
      />
      <button type="button" className={`btn small ${id ? "" : "primary"}`} onClick={save} disabled={pending || !dirty}>
        {pending ? "กำลังบันทึก…" : id ? "บันทึก" : "+ เพิ่มห้อง"}
      </button>
      {id && (
        <button type="button" className="btn small danger" onClick={remove} disabled={pending}>
          ลบ
        </button>
      )}
      {msg && <span className="action-error" role="alert">{msg}</span>}
    </div>
  );
}
