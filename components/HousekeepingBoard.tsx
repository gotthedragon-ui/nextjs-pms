"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, redirectToLoginIfSignedOut } from "@/lib/client";
import { ROOM_STATUS_LABEL, formatThaiDateTime, timeAgoThai, type RoomStatus } from "@/lib/logic";
import type { HousekeepingLiveData } from "@/lib/service";
import Icon from "./Icon";
import RoomTag from "./RoomTag";

const POLL_MS = 12_000;
const SOUND_KEY = "mini_pms_hk_sound";

/** Soft two-tone lobby chime via Web Audio API — zero audio file dependencies. */
function playLobbyChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [659.25, 880]; // E5 → A5 pleasant front-desk chime
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.16);
      gain.gain.setValueAtTime(0.001, now + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.16 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.16 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.16);
      osc.stop(now + idx * 0.16 + 0.38);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 900);
  } catch {
    // Ignore autoplay restrictions until user clicks sound toggle
  }
}

export default function HousekeepingBoard({ initialData }: { initialData: HousekeepingLiveData }) {
  const [data, setData] = useState<HousekeepingLiveData>(initialData);
  const [soundOn, setSoundOn] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busyRoomId, setBusyRoomId] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [newArrivalAlert, setNewArrivalAlert] = useState("");
  const [error, setError] = useState("");

  const prevDirtyIdsRef = useRef<Set<number>>(new Set(initialData.dirtyRooms.map((r) => r.id)));
  const soundOnRef = useRef(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SOUND_KEY) === "1";
      setSoundOn(saved);
      soundOnRef.current = saved;
    } catch {
      // ignore storage errors
    }
  }, []);

  const fetchLive = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const fresh = await api<HousekeepingLiveData>("GET", "/api/housekeeping/live");
      const freshDirtyIds = new Set(fresh.dirtyRooms.map((r) => r.id));
      const newlyAdded = fresh.dirtyRooms.filter((r) => !prevDirtyIdsRef.current.has(r.id));
      if (newlyAdded.length > 0 && !manual) {
        const roomNums = newlyAdded.map((r) => `ห้อง ${r.number}`).join(", ");
        setNewArrivalAlert(`มีห้องรอทำความสะอาดใหม่: ${roomNums}`);
        if (soundOnRef.current) playLobbyChime();
      }
      prevDirtyIdsRef.current = freshDirtyIds;
      setData(fresh);
      setError("");
      window.dispatchEvent(new Event("pms:hk-updated"));
    } catch (e) {
      if (redirectToLoginIfSignedOut(e)) return;
      if (manual) {
        setError(e instanceof Error ? e.message : "อัปเดตข้อมูลไม่สำเร็จ");
      } else {
        // Background refresh failed (network etc.): say so, or the board looks live while it is not.
        setError("อัปเดตข้อมูลอัตโนมัติไม่สำเร็จ ข้อมูลบนจออาจไม่ใช่ล่าสุด กรุณาตรวจเครือข่ายหรือกดรีเฟรช");
      }
    } finally {
      if (manual) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void fetchLive(false);
    }, POLL_MS);
    const onVis = () => {
      if (document.visibilityState === "visible") void fetchLive(false);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [fetchLive]);

  function toggleSound() {
    const next = !soundOn;
    setSoundOn(next);
    soundOnRef.current = next;
    try {
      window.localStorage.setItem(SOUND_KEY, next ? "1" : "0");
    } catch {
      // ignore
    }
    if (next) playLobbyChime();
  }

  async function updateStatus(roomId: number, roomNumber: string, status: RoomStatus, confirmMsg?: string) {
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    setBusyRoomId(roomId);
    setError("");
    setNotice("");
    setNewArrivalAlert("");
    try {
      await api("POST", `/api/rooms/${roomId}/status`, { status });
      const msg =
        status === "clean"
          ? `ห้อง ${roomNumber}: ทำความสะอาดเสร็จแล้ว — พร้อมรับแขก`
          : status === "dirty"
            ? `ห้อง ${roomNumber}: แจ้งให้ทำความสะอาดแล้ว`
            : `ห้อง ${roomNumber}: ปิดซ่อมแล้ว`;
      setNotice(msg);
      await fetchLive(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "เปลี่ยนสถานะห้องไม่สำเร็จ");
    } finally {
      setBusyRoomId(null);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>งานแม่บ้าน · ต้องทำความสะอาด {data.counts.dirty} ห้อง</h1>
          <p className="page-sub">
            อัปเดตอัตโนมัติทุก 12 วินาที (ล่าสุด {formatThaiDateTime(data.updatedAt, "short")}) · ห้องที่มีแขกเข้าวันนี้จะแสดงบนสุด
          </p>
        </div>
        <div className="actions">
          <button
            type="button"
            className={`btn small ${soundOn ? "primary" : ""}`}
            onClick={toggleSound}
            aria-pressed={soundOn}
          >
            <Icon name="bell" size={16} />
            {soundOn ? "เสียงเตือน: เปิด" : "เสียงเตือน: ปิด"}
          </button>
          <button type="button" className="btn small" onClick={() => void fetchLive(true)} disabled={refreshing}>
            {refreshing ? "กำลังอัปเดต…" : "อัปเดตตอนนี้"}
          </button>
        </div>
      </div>

      {newArrivalAlert && (
        <div className="alert warn" role="status">
          <Icon name="bell" size={18} />
          <span><b>{newArrivalAlert}</b></span>
        </div>
      )}
      {notice && <div className="alert ok" role="status">{notice}</div>}
      {error && <div className="alert error" role="alert">{error}</div>}

      <div className="grid cols-4" style={{ marginBottom: 18 }}>
        <div className="card stat">
          <div className="label">รอทำความสะอาดตอนนี้</div>
          <div className="value">{data.counts.dirty}</div>
        </div>
        <div className="card stat">
          <div className="label">ด่วน (มีแขกเข้าวันนี้)</div>
          <div className="value" style={data.counts.urgent > 0 ? { color: "var(--dirty-ink)" } : undefined}>
            {data.counts.urgent}
          </div>
        </div>
        <div className="card stat">
          <div className="label">ทำเสร็จแล้ววันนี้</div>
          <div className="value">{data.turnaround.completedTodayCount}</div>
        </div>
        <div className="card stat">
          <div className="label">เวลาทำความสะอาดเฉลี่ย</div>
          <div className="value">
            {data.turnaround.avgMinutes != null ? `${data.turnaround.avgMinutes} นาที` : "—"}
          </div>
          <div className="muted small">
            {data.turnaround.completedCount > 0 ? `จาก ${data.turnaround.completedCount} ครั้งใน 30 วันล่าสุด` : "จะเริ่มคำนวณเมื่อกดทำเสร็จ"}
          </div>
        </div>
      </div>

      {data.dirtyRooms.length === 0 ? (
        <div className="card empty">ไม่มีห้องค้าง 🎉 ทุกห้องพร้อมรับแขกแล้ว</div>
      ) : (
        <div className="hk-list">
          {data.dirtyRooms.map((r) => {
            const overdue = r.waitingMinutes >= 30;
            return (
              <div key={r.id} className={`card hk-card ${r.urgent ? "urgent" : ""}`}>
                <div className="actions" style={{ justifyContent: "space-between" }}>
                  <div className="actions">
                    <RoomTag number={r.number} size="lg" />
                    <span className="muted">{r.type}</span>
                  </div>
                  {overdue && <span className="badge error">รอ {r.waitingMinutes} นาที</span>}
                </div>
                {r.urgent && <div className="alert warn" style={{ margin: 0 }}>มีแขกเข้าวันนี้ — ทำก่อน</div>}
                <div className="muted">
                  {r.isCheckOut ? "เช็คเอาท์" : "แจ้งทำความสะอาด"} {timeAgoThai(r.statusUpdatedAt)}
                </div>
                <button
                  type="button"
                  className="btn primary big"
                  disabled={busyRoomId === r.id}
                  onClick={() => void updateStatus(r.id, r.number, "clean")}
                >
                  {busyRoomId === r.id ? "กำลังบันทึก…" : "ทำเสร็จแล้ว ✓"}
                </button>
              </div>
            );
          })}
        </div>
      )}

      <section className="card" style={{ marginTop: 24 }}>
        <div className="card-head">
          <h2>ห้องอื่น ๆ</h2>
          <span className="muted small">
            สะอาด {data.counts.clean}
            {data.counts.outOfOrder > 0 ? ` · ปิดซ่อม ${data.counts.outOfOrder}` : ""}
          </span>
        </div>
        <table className="rtable">
          <thead>
            <tr><th>ห้อง</th><th>สถานะ</th><th>คืนนี้</th><th></th></tr>
          </thead>
          <tbody>
            {data.otherRooms.map((r) => (
              <tr key={r.id}>
                <td className="cell-head" data-label="">
                  <RoomTag number={r.number} muted={r.status === "out_of_order"} /> <span className="muted">{r.type}</span>
                </td>
                <td data-label="สถานะ"><span className={`badge ${r.status}`}>{ROOM_STATUS_LABEL[r.status]}</span></td>
                <td data-label="คืนนี้" style={{ whiteSpace: "nowrap" }}>{r.occupiedTonight ? "มีแขก" : "ว่าง"}</td>
                <td className="cell-action" data-label="">
                  <div className="actions" style={{ justifyContent: "flex-end" }}>
                    <button
                      type="button"
                      className="btn small"
                      disabled={busyRoomId === r.id}
                      onClick={() => void updateStatus(r.id, r.number, "dirty")}
                    >
                      ต้องทำความสะอาด
                    </button>
                    {r.status === "out_of_order" ? (
                      <button
                        type="button"
                        className="btn small"
                        disabled={busyRoomId === r.id}
                        onClick={() => void updateStatus(r.id, r.number, "clean")}
                      >
                        ซ่อมเสร็จ
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn small danger"
                        disabled={busyRoomId === r.id}
                        onClick={() =>
                          void updateStatus(
                            r.id,
                            r.number,
                            "out_of_order",
                            `ปิดซ่อมห้อง ${r.number}? ห้องนี้จะไม่แสดงในการค้นหาห้องว่างจนกว่าจะกดซ่อมเสร็จ`,
                          )
                        }
                      >
                        ปิดซ่อม
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
