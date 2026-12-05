"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ClientError } from "@/lib/client";
import {
  CHANNEL_LABEL,
  addDays,
  formatTHB,
  todayInBangkok,
  type ChannelSyncLog,
  type OtaChannel,
  type Room,
} from "@/lib/logic";

interface SyncResponse {
  imported: number;
  duplicates: number;
  conflicts: number;
  errors: number;
  logs: ChannelSyncLog[];
}

export default function ChannelSyncForm({
  rooms,
  icalTokens,
  canRotate = false,
}: {
  rooms: Room[];
  /** roomId → secret feed token (the link given to Agoda / Booking.com) */
  icalTokens: Record<number, string>;
  canRotate?: boolean;
}) {
  const router = useRouter();
  const defaultRoomId = String(rooms[0]?.id ?? "");
  const today = todayInBangkok();

  // Client-safe origin for display without SSR hydration mismatch
  const [origin, setOrigin] = useState("");
  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  // Panel 1: Outbound iCal feed
  const [exportRoomId, setExportRoomId] = useState(defaultRoomId);
  const [copied, setCopied] = useState(false);

  // Panel 2: Inbound OTA sync
  const [mode, setMode] = useState<"booking" | "ical">("booking");
  const [channel, setChannel] = useState<OtaChannel>("agoda");
  const [syncRoomId, setSyncRoomId] = useState(defaultRoomId);
  const [externalRef, setExternalRef] = useState("");
  const [guestName, setGuestName] = useState("");
  const [contact, setContact] = useState("");
  const [guests, setGuests] = useState("2");
  const [checkIn, setCheckIn] = useState(addDays(today, 4));
  const [checkOut, setCheckOut] = useState(addDays(today, 6));
  const [rate, setRate] = useState("");
  const [icsText, setIcsText] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<SyncResponse | null>(null);

  const exportRoom = rooms.find((r) => String(r.id) === exportRoomId);
  // Public link for the OTA: secret token, no guest data. The staff download below keeps guest names and needs login.
  const exportToken = exportRoom ? icalTokens[exportRoom.id] : undefined;
  const feedPath = exportToken ? `/api/ical/${exportToken}` : "";
  const staffDownloadPath = exportRoom ? `/api/rooms/${exportRoom.id}/ical` : "";
  const fullFeedUrl = origin && feedPath ? `${origin}${feedPath}` : feedPath;
  const [rotating, setRotating] = useState(false);

  async function rotateLink() {
    if (!exportRoom) return;
    if (!window.confirm(`สร้างลิงก์ใหม่ของห้อง ${exportRoom.number}? ลิงก์เดิมจะใช้ไม่ได้ทันที ต้องนำลิงก์ใหม่ไปวางใน Agoda / Booking.com อีกครั้ง`)) return;
    setRotating(true);
    try {
      await api("POST", `/api/rooms/${exportRoom.id}/ical-token`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "สร้างลิงก์ใหม่ไม่สำเร็จ");
    } finally {
      setRotating(false);
    }
  }

  async function copyUrl() {
    if (!fullFeedUrl) return;
    try {
      await navigator.clipboard.writeText(fullFeedUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  function fillSample() {
    const num = Math.floor(10000 + Math.random() * 89999);
    const prefix = channel === "agoda" ? "AGD" : "BDC";
    if (mode === "booking") {
      setExternalRef(`${prefix}-${num}`);
      setGuestName(channel === "agoda" ? "Tanaka Hiroshi" : "Emma Lindqvist");
      setContact(channel === "agoda" ? "hiroshi@example.com" : "emma@example.com");
      setGuests("2");
      setCheckIn(addDays(today, 5));
      setCheckOut(addDays(today, 7));
      setRate("");
    } else {
      const ci = addDays(today, 8).replace(/-/g, "");
      const co = addDays(today, 10).replace(/-/g, "");
      setIcsText(
        [
          "BEGIN:VCALENDAR",
          "VERSION:2.0",
          `PRODID:-//${CHANNEL_LABEL[channel]}//Calendar Export//EN`,
          "BEGIN:VEVENT",
          `UID:${prefix.toLowerCase()}-${num}@ota.example`,
          `DTSTART;VALUE=DATE:${ci}`,
          `DTEND;VALUE=DATE:${co}`,
          `SUMMARY:${CHANNEL_LABEL[channel]} - Guest ${num}`,
          "END:VEVENT",
          "END:VCALENDAR",
        ].join("\n"),
      );
    }
    setError("");
  }

  async function submitSync(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setResult(null);
    setPending(true);
    try {
      const payload =
        mode === "ical"
          ? { channel, roomId: Number(syncRoomId), mode: "ical", icsText }
          : {
              channel,
              roomId: Number(syncRoomId),
              mode: "booking",
              booking: {
                externalRef,
                guestName,
                contact,
                guests: Number(guests),
                checkIn,
                checkOut,
                rate: rate === "" ? undefined : Number(rate),
              },
            };
      const res = await api<SyncResponse>("POST", "/api/channels/sync", payload);
      setResult(res);
      if (res.imported > 0 && mode === "booking") {
        setExternalRef("");
        setGuestName("");
        setContact("");
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof ClientError ? err.message : "บันทึกข้อมูลไม่สำเร็จ กรุณาลองใหม่");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid cols-2" style={{ marginBottom: 18 }}>
      <section className="card">
        <div className="actions" style={{ marginBottom: 10 }}>
          <span className="step-badge">1</span>
          <h2 style={{ margin: 0 }}>ส่งตารางห้องว่างไปที่ Agoda / Booking.com</h2>
        </div>
        <p className="muted small" style={{ marginTop: 0 }}>
          คัดลอกลิงก์ปฏิทินของแต่ละห้องไปวางในระบบหลังบ้านของ Agoda หรือ Booking.com (เมนูเชื่อมต่อปฏิทิน / Calendar Sync) เพื่อปิดวันขายอัตโนมัติเมื่อมีลูกค้าจองที่หน้าเคาน์เตอร์
        </p>

        <div className="form" style={{ maxWidth: "none" }}>
          <label htmlFor="ota-export-room">
            เลือกห้องพักที่ต้องการเชื่อมต่อ
            <select
              id="ota-export-room"
              name="exportRoomId"
              value={exportRoomId}
              onChange={(e) => { setExportRoomId(e.target.value); setCopied(false); }}
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  ห้อง {r.number} · {r.type} · {formatTHB(r.rate)}
                </option>
              ))}
            </select>
          </label>

          <label htmlFor="ota-export-url">
            ลิงก์ปฏิทินสำหรับนำไปวาง (iCal)
            <input
              id="ota-export-url"
              name="exportUrl"
              readOnly
              value={fullFeedUrl}
              onFocus={(e) => e.currentTarget.select()}
            />
          </label>

          <div className="actions">
            <button type="button" className="btn primary" onClick={copyUrl}>
              {copied ? "คัดลอกลิงก์แล้ว ✓" : "คัดลอกลิงก์"}
            </button>
            {staffDownloadPath && (
              <a className="btn" href={staffDownloadPath} download={`room-${exportRoom?.number ?? "feed"}.ics`}>
                ดาวน์โหลดไฟล์ปฏิทิน (.ics)
              </a>
            )}
            {canRotate && exportRoom && (
              <button type="button" className="btn danger" onClick={rotateLink} disabled={rotating}>
                {rotating ? "กำลังสร้าง…" : "สร้างลิงก์ใหม่"}
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="card">
        <div className="toolbar" style={{ marginBottom: 12 }}>
          <span className="step-badge">2</span>
          <h2 style={{ margin: 0 }}>รับข้อมูลการจองจาก Agoda / Booking.com</h2>
          <span className="spacer" />
          <button type="button" className="btn small" onClick={fillSample}>
            เติมข้อมูลตัวอย่าง
          </button>
        </div>

        <div className="seg-group" role="tablist" aria-label="รูปแบบการรับข้อมูล" style={{ marginBottom: 14 }}>
          <button
            type="button"
            className={mode === "booking" ? "active" : undefined}
            onClick={() => { setMode("booking"); setError(""); setResult(null); }}
          >
            กรอกการจองจากเว็บไซต์
          </button>
          <button
            type="button"
            className={mode === "ical" ? "active" : undefined}
            onClick={() => { setMode("ical"); setError(""); setResult(null); }}
          >
            นำเข้าจากปฏิทิน (iCal)
          </button>
        </div>

        <form onSubmit={submitSync} className="form" style={{ maxWidth: "none" }} noValidate>
          {error && <div className="alert error" role="alert" style={{ margin: 0 }}>{error}</div>}
          {result && (
            <div className={`alert ${result.conflicts + result.errors > 0 ? "warn" : "ok"}`} role="status" style={{ margin: 0 }}>
              <div>
                ตรวจสอบเสร็จสิ้น: บันทึกใหม่ <b>{result.imported}</b> รายการ · ข้ามรายการซ้ำ <b>{result.duplicates}</b> · ห้องไม่ว่าง (ชนกัน) <b>{result.conflicts}</b>
                {result.errors > 0 ? ` · ข้อมูลไม่ถูกต้อง ${result.errors}` : ""}
                {result.logs[0] ? <div className="small">{result.logs[0].message}</div> : null}
              </div>
            </div>
          )}

          <div className="row2">
            <label htmlFor="ota-channel">
              เว็บไซต์ที่รับจอง
              <select id="ota-channel" name="channel" value={channel} onChange={(e) => setChannel(e.target.value as OtaChannel)}>
                <option value="agoda">Agoda</option>
                <option value="booking.com">Booking.com</option>
              </select>
            </label>
            <label htmlFor="ota-room">
              เลือกห้องพัก
              <select id="ota-room" name="roomId" value={syncRoomId} onChange={(e) => setSyncRoomId(e.target.value)}>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    ห้อง {r.number} · {r.type} ({formatTHB(r.rate)})
                  </option>
                ))}
              </select>
            </label>
          </div>

          {mode === "booking" ? (
            <>
              <div className="row2">
                <label htmlFor="ota-ref">
                  หมายเลขการจองจากเว็บ (ป้องกันบันทึกซ้ำ)
                  <input id="ota-ref" name="externalRef" value={externalRef} onChange={(e) => setExternalRef(e.target.value)} placeholder="เช่น AGD-88421" />
                </label>
                <label htmlFor="ota-guest">
                  ชื่อ-นามสกุลผู้เข้าพัก
                  <input id="ota-guest" name="guestName" value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="กรอกชื่อผู้เข้าพัก" />
                </label>
              </div>
              <div className="row2">
                <label htmlFor="ota-checkin">
                  วันเข้าพัก (เช็คอิน)
                  <input id="ota-checkin" name="checkIn" type="date" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} />
                </label>
                <label htmlFor="ota-checkout">
                  วันออก (เช็คเอาท์)
                  <input id="ota-checkout" name="checkOut" type="date" value={checkOut} onChange={(e) => setCheckOut(e.target.value)} />
                </label>
              </div>
              <div className="row2">
                <label htmlFor="ota-rate">
                  ราคาต่อคืนที่ขาย (เว้นว่าง = ราคาห้อง)
                  <input id="ota-rate" name="rate" type="number" min={0} value={rate} onChange={(e) => setRate(e.target.value)} placeholder="ดึงตามราคาห้อง" />
                </label>
                <label htmlFor="ota-guests">
                  จำนวนผู้เข้าพัก
                  <input id="ota-guests" name="guests" type="number" min={1} max={10} value={guests} onChange={(e) => setGuests(e.target.value)} />
                </label>
              </div>
            </>
          ) : (
            <label htmlFor="ota-ics">
              วางข้อมูลปฏิทิน (iCal) ที่คัดลอกจาก Agoda หรือ Booking.com
              <textarea
                id="ota-ics"
                name="icsText"
                rows={6}
                value={icsText}
                onChange={(e) => setIcsText(e.target.value)}
                placeholder={"BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:agoda-123\nDTSTART;VALUE=DATE:20261220\nDTEND;VALUE=DATE:20261222\nSUMMARY:Agoda Guest\nEND:VEVENT\nEND:VCALENDAR"}
              />
            </label>
          )}

          <button className="btn primary" disabled={pending}>
            {pending ? "กำลังตรวจสอบและบันทึก…" : `บันทึกการจองจาก ${CHANNEL_LABEL[channel]}`}
          </button>
        </form>
      </section>
    </div>
  );
}
