// The only module that reads or writes hotel data. API routes and server-rendered pages both
// call these functions, so every rule (validation, double-booking, status workflow, audit trail) lives here once.

import { hashPassword, randomToken, verifyPassword } from "./auth-crypto.ts";
import { getDb, lockBooking, lockRoom, lockRoomsByType, transaction, type DbClient, type Row } from "./db.ts";
import { ApiError, notFound, validationError } from "./errors.ts";
import {
  normalizeCommitRow,
  validateNewPassword,
  CHANNEL_LABEL,
  PAYMENT_METHOD_LABEL,
  ROOM_STATUS_LABEL,
  STATUS_LABEL,
  addDays,
  availableRooms,
  bookingTotal,
  calculateReceiptAmounts,
  checkTransition,
  findConflicts,
  formatBookingRef,
  formatSource,
  formatTHB,
  formatThaiDate,
  formatThaiDateOnly,
  formatThaiMonth,
  generateRoomICal,
  isOtaChannel,
  isStaffRole,
  isValidISODate,
  monthlyReport,
  nights,
  parseBookingInput,
  parseFlexibleDate,
  parseICalEvents,
  parsePublicBookingInput,
  parseReceiptInput,
  parseRoomInput,
  toCsv,
  todayInBangkok,
  validateDates,
  type AuditLog,
  type Booking,
  type BookingStatus,
  type ChannelSyncLog,
  type HousekeepingTurnaround,
  type OtaChannel,
  type PaymentMethod,
  type RawImportRow,
  type Receipt,
  type Room,
  type RoomStatus,
  type SessionUser,
  type StaffRole,
} from "./logic.ts";

// ---------- actor & audit helpers ----------

export interface Actor {
  username: string;
  displayName: string;
  role: string;
}

const SYSTEM_ACTOR: Actor = { username: "system", displayName: "ระบบ", role: "system" };
const GUEST_ACTOR: Actor = { username: "guest", displayName: "แขกจองตรง", role: "guest" };

async function recordAudit(
  db: DbClient,
  actor: Actor,
  action: string,
  entityType: AuditLog["entityType"],
  entityId: number | null,
  summary: string,
): Promise<void> {
  await db.execute(
    `INSERT INTO audit_logs (actor_username, actor_name, actor_role, action, entity_type, entity_id, summary, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [actor.username, actor.displayName, actor.role, action, entityType, entityId, summary, new Date().toISOString()],
  );
}

// ---------- row mapping & sorting ----------

function compareRoomNumber(a: string, b: string): number {
  const na = /^\d+$/.test(a) ? Number(a) : Number.NaN;
  const nb = /^\d+$/.test(b) ? Number(b) : Number.NaN;
  if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
  if (!Number.isNaN(na)) return -1;
  if (!Number.isNaN(nb)) return 1;
  return a.localeCompare(b, undefined, { numeric: true });
}

const toRoom = (r: Row): Room => ({
  id: Number(r.id),
  number: String(r.number),
  type: String(r.type),
  rate: Number(r.rate),
  status: r.status as RoomStatus,
  statusUpdatedAt: String(r.status_updated_at),
});

const toBooking = (r: Row): Booking => ({
  id: Number(r.id),
  roomId: Number(r.room_id),
  roomNumber: r.room_number == null ? undefined : String(r.room_number),
  guestName: String(r.guest_name),
  contact: String(r.contact),
  guests: Number(r.guests),
  checkIn: String(r.check_in),
  checkOut: String(r.check_out),
  rate: Number(r.rate),
  source: String(r.source),
  note: String(r.note),
  status: r.status as BookingStatus,
  createdAt: String(r.created_at),
  checkedInAt: (r.checked_in_at as string | null) ?? null,
  checkedOutAt: (r.checked_out_at as string | null) ?? null,
  externalRef: r.external_ref == null ? "" : String(r.external_ref),
  verifiedAt: (r.verified_at as string | null | undefined) ?? null,
});

const toReceipt = (r: Row): Receipt => ({
  id: Number(r.id),
  receiptNo: String(r.receipt_no),
  bookingId: Number(r.booking_id),
  roomNumber: r.room_number == null ? undefined : String(r.room_number),
  roomType: r.room_type == null ? undefined : String(r.room_type),
  guestName: r.guest_name == null ? undefined : String(r.guest_name),
  checkIn: r.check_in == null ? undefined : String(r.check_in),
  checkOut: r.check_out == null ? undefined : String(r.check_out),
  payerName: String(r.payer_name),
  taxId: String(r.tax_id),
  paymentMethod: r.payment_method as PaymentMethod,
  includeVat: Number(r.include_vat) === 1,
  nights: Number(r.nights),
  rate: Number(r.rate),
  subtotal: Number(r.subtotal),
  vatAmount: Number(r.vat_amount),
  grandTotal: Number(r.grand_total),
  issuedAt: String(r.issued_at),
  voidedAt: r.voided_at == null ? null : String(r.voided_at),
  voidedBy: r.voided_by == null ? "" : String(r.voided_by),
  voidReason: r.void_reason == null ? "" : String(r.void_reason),
});

const toSyncLog = (r: Row): ChannelSyncLog => ({
  id: Number(r.id),
  channel: r.channel as OtaChannel,
  roomId: Number(r.room_id),
  roomNumber: r.room_number == null ? undefined : String(r.room_number),
  externalRef: String(r.external_ref),
  guestName: String(r.guest_name),
  checkIn: String(r.check_in),
  checkOut: String(r.check_out),
  result: r.result as ChannelSyncLog["result"],
  message: String(r.message),
  syncedAt: String(r.synced_at),
});

const toAuditLog = (r: Row): AuditLog => ({
  id: Number(r.id),
  actorUsername: String(r.actor_username),
  actorName: String(r.actor_name),
  actorRole: String(r.actor_role),
  action: String(r.action),
  entityType: r.entity_type as AuditLog["entityType"],
  entityId: r.entity_id == null ? null : Number(r.entity_id),
  summary: String(r.summary),
  createdAt: String(r.created_at),
});

// Guest / dates / room come from the receipt's own snapshot, not the live booking:
// an issued accounting document must print the same every time, even if the booking is edited afterwards.
const RECEIPT_SELECT = `SELECT rc.* FROM receipts rc`;

/** What the API returns for a booking: the stored fields plus the computed price. */
export function bookingJSON(b: Booking) {
  return { ...b, nights: nights(b), total: bookingTotal(b) };
}

const BOOKING_SELECT = `SELECT b.*, r.number AS room_number FROM bookings b JOIN rooms r ON r.id = b.room_id`;

// ---------- staff authentication & audit logs ----------

let cachedDummyHash: string | undefined;
function dummyPasswordHash(): string {
  return (cachedDummyHash ??= hashPassword(randomToken(16)));
}

export async function authenticateStaff(rawUsername: unknown, rawPassword: unknown): Promise<SessionUser> {
  const username = typeof rawUsername === "string" ? rawUsername.trim() : "";
  const password = typeof rawPassword === "string" ? rawPassword : "";
  const errors: Record<string, string> = {};
  if (!username) errors.username = "กรุณากรอกชื่อผู้ใช้";
  if (!password) errors.password = "กรุณากรอกรหัสผ่าน";
  if (Object.keys(errors).length) throw validationError(errors);

  const db = getDb();
  const row = await db.queryOne("SELECT * FROM users WHERE LOWER(username) = LOWER(?)", [username]);
  // Unknown username still pays for one scrypt, so response time does not reveal which usernames exist.
  const passwordOk = verifyPassword(password, row ? String(row.password_hash) : dummyPasswordHash());
  if (!row || !passwordOk) {
    throw new ApiError(401, "invalid_credentials", "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง");
  }

  const user: SessionUser = {
    id: Number(row.id),
    username: String(row.username),
    displayName: String(row.display_name),
    role: row.role as StaffRole,
    sessionVersion: Number(row.session_version ?? 0),
    // Also force a change when a database from before this fix still has a weak password such as "1234"
    // (the flag column was added with 0 for existing accounts).
    ...(Number(row.must_change_password) === 1 ||
    (process.env.NODE_ENV === "production" && validateNewPassword(password, username) !== null)
      ? { mustChangePassword: true }
      : {}),
  };
  await recordAudit(db, user, "auth.login", "auth", user.id, `${user.displayName} (${user.username}) เข้าสู่ระบบ`);
  return user;
}

/** A signed-in staff member changes their own password (required after the first login in production). */
export async function changeOwnPassword(user: SessionUser, rawCurrent: unknown, rawNext: unknown): Promise<SessionUser> {
  const current = typeof rawCurrent === "string" ? rawCurrent : "";
  const fields: Record<string, string> = {};
  if (!current) fields.currentPassword = "กรุณากรอกรหัสผ่านปัจจุบัน";
  const nextError = validateNewPassword(rawNext, user.username);
  if (nextError) fields.newPassword = nextError;
  else if (rawNext === current) fields.newPassword = "รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสเดิม";
  if (Object.keys(fields).length) throw validationError(fields);

  return transaction(async (db) => {
    const row = await db.queryOne("SELECT * FROM users WHERE id = ?", [user.id]);
    if (!row) throw new ApiError(401, "unauthorized", "กรุณาเข้าสู่ระบบใหม่");
    if (!verifyPassword(current, String(row.password_hash))) {
      throw validationError({ currentPassword: "รหัสผ่านปัจจุบันไม่ถูกต้อง" });
    }
    // Bumping session_version logs out every other device/cookie of this account (e.g. a stolen one).
    const nextVersion = Number(row.session_version ?? 0) + 1;
    await db.execute("UPDATE users SET password_hash = ?, must_change_password = 0, session_version = ? WHERE id = ?", [
      hashPassword(rawNext as string),
      nextVersion,
      user.id,
    ]);
    const updated: SessionUser = {
      id: user.id,
      username: String(row.username),
      displayName: String(row.display_name),
      role: row.role as StaffRole,
      sessionVersion: nextVersion,
    };
    await recordAudit(db, updated, "auth.password", "auth", user.id, `${user.displayName} (${user.username}) เปลี่ยนรหัสผ่าน`);
    return updated;
  });
}

/**
 * Checks a signed cookie against the users table on every request:
 * - account deleted → logged out
 * - password changed since the cookie was issued (session_version moved on) → logged out
 * - role / name changed → the new values apply at once instead of after up to 7 days
 */
export async function resolveSessionUser(tokenUser: SessionUser | null): Promise<SessionUser | null> {
  if (!tokenUser) return null;
  const row = await getDb().queryOne("SELECT * FROM users WHERE id = ?", [tokenUser.id]);
  if (!row) return null;
  const dbVersion = Number(row.session_version ?? 0);
  if ((tokenUser.sessionVersion ?? 0) !== dbVersion) return null;
  const role = String(row.role);
  if (!isStaffRole(role)) return null;
  return {
    id: Number(row.id),
    username: String(row.username),
    displayName: String(row.display_name),
    role,
    sessionVersion: dbVersion,
    ...(tokenUser.mustChangePassword || Number(row.must_change_password) === 1 ? { mustChangePassword: true } : {}),
  };
}

export async function listAuditLogs(
  f: { entityType?: string | null; entityId?: number | null; q?: string | null; limit?: number } = {},
): Promise<AuditLog[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (f.entityType) {
    where.push("entity_type = ?");
    params.push(f.entityType);
  }
  if (f.entityId != null && Number.isInteger(f.entityId)) {
    where.push("entity_id = ?");
    params.push(f.entityId);
  }
  if (f.q) {
    const escaped = f.q.replace(/[\\%_]/g, "\\$&");
    where.push("(LOWER(summary) LIKE LOWER(?) ESCAPE '\\' OR LOWER(actor_name) LIKE LOWER(?) ESCAPE '\\' OR LOWER(actor_username) LIKE LOWER(?) ESCAPE '\\')");
    params.push(`%${escaped}%`, `%${escaped}%`, `%${escaped}%`);
  }
  const limit = Math.min(Math.max(1, f.limit ?? 100), 300);
  params.push(limit);
  const sql = `SELECT * FROM audit_logs ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY id DESC LIMIT ?`;
  const rows = await getDb().query(sql, params);
  return rows.map(toAuditLog);
}

// ---------- rooms ----------

export async function listRooms(): Promise<Room[]> {
  const rows = await getDb().query("SELECT * FROM rooms");
  return rows.map(toRoom).sort((a, b) => compareRoomNumber(a.number, b.number));
}

export async function getRoom(id: number, db: DbClient = getDb()): Promise<Room> {
  const r = await db.queryOne("SELECT * FROM rooms WHERE id = ?", [id]);
  if (!r) throw notFound("ห้องนี้");
  return toRoom(r);
}

async function assertUniqueNumber(db: DbClient, number: string, exceptId?: number): Promise<void> {
  const dup = await db.queryOne("SELECT id FROM rooms WHERE number = ? AND id <> ?", [number, exceptId ?? 0]);
  if (dup) throw validationError({ number: `มีห้อง ${number} อยู่แล้ว` });
}

export async function createRoom(raw: Record<string, unknown>, actor: Actor = SYSTEM_ACTOR): Promise<Room> {
  const p = parseRoomInput(raw);
  if (!p.ok) throw validationError(p.errors);
  return transaction(async (db) => {
    await assertUniqueNumber(db, p.value.number!);
    const inserted = await db.queryOne<{ id: number }>(
      "INSERT INTO rooms (number, type, rate, status, status_updated_at, ical_token) VALUES (?, ?, ?, 'clean', ?, ?) RETURNING id",
      [p.value.number!, p.value.type!, p.value.rate!, new Date().toISOString(), randomToken()],
    );
    const created = await getRoom(Number(inserted!.id), db);
    await recordAudit(
      db,
      actor,
      "room.create",
      "room",
      created.id,
      `เพิ่มห้อง ${created.number} (${created.type}, ${formatTHB(created.rate)}/คืน)`,
    );
    return created;
  });
}

export async function updateRoom(id: number, raw: Record<string, unknown>, actor: Actor = SYSTEM_ACTOR): Promise<Room> {
  const p = parseRoomInput(raw, true);
  if (!p.ok) throw validationError(p.errors);
  return transaction(async (db) => {
    const room = await getRoom(id, db);
    const next = { ...room, ...p.value };
    if (next.number !== room.number) await assertUniqueNumber(db, next.number, id);
    // Existing bookings keep the price they were sold at; only new bookings use the new rate.
    await db.execute("UPDATE rooms SET number = ?, type = ?, rate = ? WHERE id = ?", [next.number, next.type, next.rate, id]);
    const changes: string[] = [];
    if (next.number !== room.number) changes.push(`เลขห้อง ${room.number} → ${next.number}`);
    if (next.type !== room.type) changes.push(`ประเภท ${room.type} → ${next.type}`);
    if (next.rate !== room.rate) changes.push(`ราคา ${formatTHB(room.rate)} → ${formatTHB(next.rate)}`);
    if (changes.length > 0) {
      await recordAudit(db, actor, "room.update", "room", id, `แก้ไขห้อง ${room.number}: ${changes.join(", ")}`);
    }
    return getRoom(id, db);
  });
}

export async function deleteRoom(id: number, actor: Actor = SYSTEM_ACTOR): Promise<void> {
  await transaction(async (db) => {
    await lockRoom(db, id);
    const room = await getRoom(id, db);
    const used = await db.queryOne<{ n: number | string }>("SELECT COUNT(*) AS n FROM bookings WHERE room_id = ?", [id]);
    if (Number(used?.n ?? 0) > 0) {
      throw new ApiError(409, "room_in_use", "ลบห้องที่มีประวัติการจองไม่ได้ ให้ตั้งเป็น 'ปิดซ่อม' แทน");
    }
    await db.execute("DELETE FROM housekeeping_logs WHERE room_id = ?", [id]);
    await db.execute("DELETE FROM channel_sync_logs WHERE room_id = ?", [id]);
    await db.execute("DELETE FROM rooms WHERE id = ?", [id]);
    await recordAudit(db, actor, "room.delete", "room", id, `ลบห้อง ${room.number} (${room.type})`);
  });
}

export async function setRoomStatus(id: number, status: unknown, actor: Actor = SYSTEM_ACTOR): Promise<Room> {
  if (status !== "clean" && status !== "dirty" && status !== "out_of_order") {
    throw validationError({ status: "สถานะห้องไม่ถูกต้อง (เลือกได้เฉพาะ สะอาด, รอทำความสะอาด หรือ ปิดซ่อม)" });
  }
  return transaction(async (db) => {
    await lockRoom(db, id);
    const prev = await getRoom(id, db);
    const now = new Date().toISOString();
    await db.execute("UPDATE rooms SET status = ?, status_updated_at = ? WHERE id = ?", [status, now, id]);

    if (status === "dirty" && prev.status !== "dirty") {
      await db.execute("INSERT INTO housekeeping_logs (room_id, booking_id, dirty_at) VALUES (?, NULL, ?)", [id, now]);
    } else if (status === "clean" && prev.status === "dirty") {
      const openLog = await db.queryOne<{ id: number; dirty_at: string }>(
        "SELECT id, dirty_at FROM housekeeping_logs WHERE room_id = ? AND cleaned_at IS NULL ORDER BY id DESC LIMIT 1",
        [id],
      );
      if (openLog) {
        const mins = Math.max(0, Math.round((Date.parse(now) - Date.parse(openLog.dirty_at)) / 60000));
        await db.execute(
          "UPDATE housekeeping_logs SET cleaned_at = ?, duration_minutes = ?, cleaned_by = ? WHERE id = ?",
          [now, mins, actor.displayName, openLog.id],
        );
      } else {
        const mins = Math.max(0, Math.round((Date.parse(now) - Date.parse(prev.statusUpdatedAt)) / 60000));
        await db.execute(
          "INSERT INTO housekeeping_logs (room_id, booking_id, dirty_at, cleaned_at, duration_minutes, cleaned_by) VALUES (?, NULL, ?, ?, ?, ?)",
          [id, prev.statusUpdatedAt, now, mins, actor.displayName],
        );
      }
    }

    if (prev.status !== status) {
      await recordAudit(
        db,
        actor,
        "room.status",
        "room",
        id,
        `เปลี่ยนสถานะห้อง ${prev.number}: ${ROOM_STATUS_LABEL[prev.status]} → ${ROOM_STATUS_LABEL[status]}`,
      );
    }
    return getRoom(id, db);
  });
}

// ---------- housekeeping turnaround & live board ----------

export async function getHousekeepingTurnaround(
  sinceIso?: string,
  untilIso?: string,
  today = todayInBangkok(),
): Promise<HousekeepingTurnaround> {
  const where = ["cleaned_at IS NOT NULL", "duration_minutes IS NOT NULL"];
  const params: unknown[] = [];
  if (sinceIso) {
    where.push("cleaned_at >= ?");
    params.push(sinceIso);
  }
  if (untilIso) {
    where.push("cleaned_at < ?");
    params.push(untilIso);
  }
  const rows = await getDb().query<{ duration_minutes: number | string; cleaned_at: string }>(
    `SELECT duration_minutes, cleaned_at FROM housekeeping_logs WHERE ${where.join(" AND ")}`,
    params,
  );
  if (rows.length === 0) {
    return { avgMinutes: null, completedCount: 0, completedTodayCount: 0 };
  }
  let sum = 0;
  let todayCount = 0;
  for (const r of rows) {
    sum += Number(r.duration_minutes);
    if (todayInBangkok(new Date(r.cleaned_at)) === today) todayCount++;
  }
  return {
    avgMinutes: Math.round(sum / rows.length),
    completedCount: rows.length,
    completedTodayCount: todayCount,
  };
}

export interface HousekeepingLiveData {
  dirtyRooms: (Room & { urgent: boolean; isCheckOut: boolean; waitingMinutes: number })[];
  otherRooms: (Room & { occupiedTonight: boolean })[];
  counts: { dirty: number; urgent: number; clean: number; outOfOrder: number };
  turnaround: HousekeepingTurnaround;
  updatedAt: string;
}

export async function getHousekeepingLiveData(today = todayInBangkok()): Promise<HousekeepingLiveData> {
  const thirtyDaysAgo = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const [rooms, tonight, checkedOutRooms, turnaround] = await Promise.all([
    listRooms(),
    listBookingsBetween(today, addDays(today, 1)),
    // Only dirty rooms whose dirty time IS a check-out time (set together in changeBookingStatus).
    // Bounded by the number of rooms, not by every check-out since the hotel opened (this runs on every poll).
    getDb().query<{ room_id: number | string }>(
      `SELECT DISTINCT b.room_id FROM bookings b JOIN rooms r ON r.id = b.room_id
       WHERE r.status = 'dirty' AND b.status = 'checked_out' AND b.checked_out_at = r.status_updated_at`,
    ),
    getHousekeepingTurnaround(thirtyDaysAgo, undefined, today),
  ]);

  const arrivingToday = new Set(tonight.filter((b) => b.status === "confirmed").map((b) => b.roomId));
  const occupied = new Set(tonight.map((b) => b.roomId));
  const checkedOutRoomIds = new Set(checkedOutRooms.map((r) => Number(r.room_id)));
  const nowMs = Date.now();

  const dirtyRooms = rooms
    .filter((r) => r.status === "dirty")
    .sort(
      (a, b) =>
        Number(!arrivingToday.has(a.id)) - Number(!arrivingToday.has(b.id)) ||
        a.statusUpdatedAt.localeCompare(b.statusUpdatedAt),
    )
    .map((r) => ({
      ...r,
      urgent: arrivingToday.has(r.id),
      isCheckOut: checkedOutRoomIds.has(r.id),
      waitingMinutes: Math.max(0, Math.round((nowMs - Date.parse(r.statusUpdatedAt)) / 60000)),
    }));

  const otherRooms = rooms
    .filter((r) => r.status !== "dirty")
    .map((r) => ({ ...r, occupiedTonight: occupied.has(r.id) }));

  return {
    dirtyRooms,
    otherRooms,
    counts: {
      dirty: dirtyRooms.length,
      urgent: dirtyRooms.filter((r) => r.urgent).length,
      clean: otherRooms.filter((r) => r.status === "clean").length,
      outOfOrder: otherRooms.filter((r) => r.status === "out_of_order").length,
    },
    turnaround,
    updatedAt: new Date(nowMs).toISOString(),
  };
}

export async function getHousekeepingSummary(today = todayInBangkok()): Promise<{ dirtyCount: number; urgentCount: number }> {
  const [rooms, tonight] = await Promise.all([listRooms(), listBookingsBetween(today, addDays(today, 1))]);
  const arrivingToday = new Set(tonight.filter((b) => b.status === "confirmed").map((b) => b.roomId));
  const dirty = rooms.filter((r) => r.status === "dirty");
  return {
    dirtyCount: dirty.length,
    urgentCount: dirty.filter((r) => arrivingToday.has(r.id)).length,
  };
}

// ---------- availability ----------

export async function searchAvailable(q: {
  checkIn?: string | null;
  checkOut?: string | null;
  type?: string | null;
  excludeBookingId?: string | number | null;
}) {
  const errors = validateDates(q.checkIn, q.checkOut);
  if (Object.keys(errors).length) throw validationError(errors);
  const rawIgnore = q.excludeBookingId != null && q.excludeBookingId !== "" ? Number(q.excludeBookingId) : undefined;
  const ignoreBookingId = rawIgnore !== undefined && Number.isInteger(rawIgnore) && rawIgnore > 0 ? rawIgnore : undefined;
  const [rooms, bookings] = await Promise.all([listRooms(), listBookingsBetween(q.checkIn!, q.checkOut!)]);
  const free = availableRooms(rooms, bookings, {
    checkIn: q.checkIn!,
    checkOut: q.checkOut!,
    type: q.type || undefined,
    ignoreBookingId,
  });
  const n = nights({ checkIn: q.checkIn!, checkOut: q.checkOut! });
  return free.map((r) => ({ ...r, nights: n, total: n * r.rate }));
}

// ---------- bookings ----------

export async function getBooking(id: number, db: DbClient = getDb()): Promise<Booking> {
  const r = await db.queryOne(`${BOOKING_SELECT} WHERE b.id = ?`, [id]);
  if (!r) throw notFound("การจองนี้");
  return toBooking(r);
}

export async function listBookings(
  f: { status?: string | null; q?: string | null; from?: string | null; to?: string | null } = {},
): Promise<Booking[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (f.status === "active") where.push("b.status IN ('confirmed','checked_in')");
  else if (f.status) {
    where.push("b.status = ?");
    params.push(f.status);
  }
  if (f.q) {
    const escaped = f.q.replace(/[\\%_]/g, "\\$&");
    where.push("(LOWER(b.guest_name) LIKE LOWER(?) ESCAPE '\\' OR LOWER(b.contact) LIKE LOWER(?) ESCAPE '\\' OR r.number = ?)");
    params.push(`%${escaped}%`, `%${escaped}%`, f.q);
  }
  if (isValidISODate(f.from)) {
    where.push("b.check_out > ?");
    params.push(f.from);
  }
  if (isValidISODate(f.to)) {
    where.push("b.check_in < ?");
    params.push(f.to);
  }
  const sql = `${BOOKING_SELECT} ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY b.check_in, b.id`;
  const rows = await getDb().query(sql, params);
  return rows.map(toBooking).sort((a, b) => {
    const cmp = a.checkIn.localeCompare(b.checkIn);
    if (cmp !== 0) return cmp;
    return compareRoomNumber(a.roomNumber ?? "", b.roomNumber ?? "");
  });
}

/** Non-cancelled bookings that touch [from, to). */
export async function listBookingsBetween(from: string, to: string): Promise<Booking[]> {
  const rows = await getDb().query(
    `${BOOKING_SELECT} WHERE b.status <> 'cancelled' AND b.check_in < ? AND b.check_out > ?`,
    [to, from],
  );
  return rows.map(toBooking);
}

async function assertNoOverlap(db: DbClient, roomId: number, checkIn: string, checkOut: string, exceptId = 0): Promise<void> {
  const clash = await db.queryOne(
    `${BOOKING_SELECT} WHERE b.room_id = ? AND b.id <> ? AND b.status <> 'cancelled'
     AND b.check_in < ? AND ? < b.check_out LIMIT 1`,
    [roomId, exceptId, checkOut, checkIn],
  );
  if (clash) {
    const c = toBooking(clash);
    throw new ApiError(
      409,
      "booking_overlap",
      `ห้อง ${c.roomNumber} ถูกจองแล้วช่วง ${formatThaiDate(c.checkIn)} – ${formatThaiDate(c.checkOut)} (${c.guestName})`,
      { details: { conflictingBookingId: c.id } },
    );
  }
}

/** Turns SQLite or PostgreSQL trigger RAISE into the same 409 the app check gives (last line of defence). */
function mapDbError(e: unknown): never {
  if (e instanceof Error && e.message.includes("BOOKING_OVERLAP")) {
    throw new ApiError(409, "booking_overlap", "ห้องนี้ถูกจองในช่วงวันที่เลือกแล้ว");
  }
  throw e;
}

/** Unique-key clash (PostgreSQL 23505 / SQLite UNIQUE constraint) → 409 instead of a 500. */
function isUniqueViolation(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  const code = (e as Error & { code?: string }).code;
  return code === "23505" || /UNIQUE constraint failed|duplicate key value/i.test(e.message);
}

async function getRoomForBooking(db: DbClient, roomId: number): Promise<Room> {
  const room = await db.queryOne("SELECT * FROM rooms WHERE id = ?", [roomId]);
  if (!room) throw validationError({ roomId: "ไม่พบห้องที่เลือก" });
  const r = toRoom(room);
  if (r.status === "out_of_order") throw validationError({ roomId: `ห้อง ${r.number} ปิดซ่อมอยู่` });
  return r;
}

export async function createBooking(
  raw: Record<string, unknown>,
  actor: Actor = SYSTEM_ACTOR,
  auditAction = "booking.create",
  skipAudit = false,
): Promise<Booking> {
  const p = parseBookingInput(raw);
  if (!p.ok) throw validationError(p.errors);
  const v = p.value;
  try {
    return await transaction(async (db) => {
      await lockRoom(db, v.roomId);
      const room = await getRoomForBooking(db, v.roomId);
      await assertNoOverlap(db, v.roomId, v.checkIn, v.checkOut);
      const inserted = await db.queryOne<{ id: number }>(
        `INSERT INTO bookings (room_id, guest_name, contact, guests, check_in, check_out, rate, source, note, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?) RETURNING id`,
        [v.roomId, v.guestName, v.contact, v.guests, v.checkIn, v.checkOut, v.rate ?? room.rate, v.source, v.note, new Date().toISOString()],
      );
      const created = await getBooking(Number(inserted!.id), db);
      if (!skipAudit) {
        await recordAudit(
          db,
          actor,
          auditAction,
          "booking",
          created.id,
          `สร้างการจอง ${formatBookingRef(created.id)} ห้อง ${created.roomNumber} (${created.guestName}) ${formatThaiDate(created.checkIn)} – ${formatThaiDate(created.checkOut)}`,
        );
      }
      return created;
    });
  } catch (e) {
    return mapDbError(e);
  }
}

/** PATCH semantics: fields not sent keep their current value. */
export async function updateBooking(id: number, raw: Record<string, unknown>, actor: Actor = SYSTEM_ACTOR): Promise<Booking> {
  try {
    return await transaction(async (db) => {
      await lockBooking(db, id);
      const cur = await getBooking(id, db);
      if (cur.status === "checked_out" || cur.status === "cancelled") {
        throw new ApiError(409, "booking_closed", `แก้ไขการจองที่ "${STATUS_LABEL[cur.status]}" แล้วไม่ได้`);
      }
      const roomChanged = raw.roomId !== undefined && Number(raw.roomId) !== cur.roomId;
      const merged = { ...cur, ...raw };
      if (roomChanged && raw.rate === undefined) delete (merged as Record<string, unknown>).rate;
      const p = parseBookingInput(merged);
      if (!p.ok) throw validationError(p.errors);
      const v = p.value;
      if (cur.status === "checked_in" && (v.roomId !== cur.roomId || v.checkIn !== cur.checkIn)) {
        throw new ApiError(409, "guest_in_house", "แขกเช็คอินแล้ว เปลี่ยนห้องหรือวันเช็คอินไม่ได้ (แก้วันเช็คเอาท์ได้)");
      }
      // Lock rooms in ascending ID order on PostgreSQL to prevent deadlocks when moving rooms.
      const roomIds = v.roomId === cur.roomId ? [cur.roomId] : [cur.roomId, v.roomId].sort((a, b) => a - b);
      for (const rid of roomIds) await lockRoom(db, rid);

      const room = v.roomId === cur.roomId ? await getRoom(v.roomId, db) : await getRoomForBooking(db, v.roomId);
      await assertNoOverlap(db, v.roomId, v.checkIn, v.checkOut, id);
      const finalRate = v.rate ?? room.rate;
      await db.execute(
        `UPDATE bookings SET room_id = ?, guest_name = ?, contact = ?, guests = ?, check_in = ?, check_out = ?,
         rate = ?, source = ?, note = ? WHERE id = ?`,
        [v.roomId, v.guestName, v.contact, v.guests, v.checkIn, v.checkOut, finalRate, v.source, v.note, id],
      );
      const updated = await getBooking(id, db);

      const diffs: string[] = [];
      if (updated.roomId !== cur.roomId) diffs.push(`ย้ายห้อง ${cur.roomNumber} → ${updated.roomNumber}`);
      if (updated.checkIn !== cur.checkIn || updated.checkOut !== cur.checkOut) {
        diffs.push(`เปลี่ยนวันพัก ${formatThaiDate(cur.checkIn)}–${formatThaiDate(cur.checkOut)} → ${formatThaiDate(updated.checkIn)}–${formatThaiDate(updated.checkOut)}`);
      }
      if (updated.rate !== cur.rate) diffs.push(`ราคา ${formatTHB(cur.rate)} → ${formatTHB(updated.rate)}`);
      if (updated.guestName !== cur.guestName) diffs.push(`ชื่อแขก ${cur.guestName} → ${updated.guestName}`);
      if (updated.guests !== cur.guests) diffs.push(`ผู้เข้าพัก ${cur.guests} → ${updated.guests} คน`);
      if (updated.note !== cur.note) diffs.push("แก้ไขหมายเหตุ");

      if (diffs.length > 0) {
        await recordAudit(
          db,
          actor,
          "booking.update",
          "booking",
          id,
          `แก้ไข ${formatBookingRef(id)} (${updated.guestName}): ${diffs.join(", ")}`,
        );
      }
      return updated;
    });
  } catch (e) {
    return mapDbError(e);
  }
}

/** Staff phoned the guest of a web booking and confirmed it is genuine (removes it from the dashboard's to-call list). */
export async function verifyWebBooking(id: number, actor: Actor = SYSTEM_ACTOR): Promise<Booking> {
  return transaction(async (db) => {
    await lockBooking(db, id);
    const b = await getBooking(id, db);
    if (b.source !== "direct-web") {
      throw new ApiError(409, "not_web_booking", "ยืนยันได้เฉพาะการจองที่มาจากหน้าเว็บของโรงแรม");
    }
    if (b.status === "cancelled") throw new ApiError(409, "invalid_transition", "การจองนี้ถูกยกเลิกแล้ว");
    if (!b.verifiedAt) {
      await db.execute("UPDATE bookings SET verified_at = ? WHERE id = ?", [new Date().toISOString(), id]);
      await recordAudit(db, actor, "booking.verify", "booking", id, `โทรยืนยันการจองผ่านเว็บ ${formatBookingRef(id)} (${b.guestName})`);
    }
    return getBooking(id, db);
  });
}

export async function changeBookingStatus(
  id: number,
  to: BookingStatus,
  today = todayInBangkok(),
  actor: Actor = SYSTEM_ACTOR,
): Promise<Booking> {
  return transaction(async (db) => {
    // Lock the booking before reading it: the status checked below must be the committed one, not a stale copy.
    await lockBooking(db, id);
    const b = await getBooking(id, db);
    await lockRoom(db, b.roomId);
    const err = checkTransition(b, to, today);
    if (err) throw new ApiError(409, "invalid_transition", err);
    if (to === "cancelled") {
      // Money was received: cancelling would leave a valid receipt for a stay that no longer counts as revenue.
      const receipt = await getReceiptByBookingId(id, db);
      if (receipt) {
        throw new ApiError(
          409,
          "receipt_exists",
          `การจองนี้ออกใบเสร็จแล้ว (${receipt.receiptNo}) — หากต้องคืนเงิน ให้ผู้จัดการยกเลิกใบเสร็จก่อน แล้วจึงยกเลิกการจอง`,
        );
      }
    }
    const now = new Date().toISOString();
    if (to === "checked_in") {
      const room = await getRoom(b.roomId, db);
      if (room.status === "out_of_order") {
        throw new ApiError(409, "invalid_transition", `ห้อง ${room.number} ปิดซ่อมอยู่ กรุณาเปลี่ยนห้องหรือเปลี่ยนสถานะห้องก่อนเช็คอิน`);
      }
      const occupant = await db.queryOne(
        `${BOOKING_SELECT} WHERE b.room_id = ? AND b.id <> ? AND b.status = 'checked_in' LIMIT 1`,
        [b.roomId, id],
      );
      if (occupant) {
        const o = toBooking(occupant);
        throw new ApiError(
          409,
          "room_occupied",
          `ห้อง ${o.roomNumber} ยังมีแขกเดิมพักอยู่ (${o.guestName}) กรุณาทำรายการเช็คเอาท์ให้แขกเดิมก่อน`,
        );
      }
      await db.execute("UPDATE bookings SET status = ?, checked_in_at = ? WHERE id = ?", [to, now, id]);
    } else if (to === "checked_out") {
      const room = await getRoom(b.roomId, db);
      await db.execute("UPDATE bookings SET status = ?, checked_out_at = ? WHERE id = ?", [to, now, id]);
      // Housekeeping sees the room immediately and starts the turnaround timer.
      if (room.status !== "out_of_order") {
        await db.execute("UPDATE rooms SET status = 'dirty', status_updated_at = ? WHERE id = ?", [now, b.roomId]);
        if (room.status !== "dirty") {
          await db.execute("INSERT INTO housekeeping_logs (room_id, booking_id, dirty_at) VALUES (?, ?, ?)", [b.roomId, b.id, now]);
        }
      }
    } else {
      await db.execute("UPDATE bookings SET status = ? WHERE id = ?", [to, id]);
    }

    await recordAudit(
      db,
      actor,
      "booking.status",
      "booking",
      id,
      `${formatBookingRef(id)} ห้อง ${b.roomNumber} (${b.guestName}): ${STATUS_LABEL[b.status]} → ${STATUS_LABEL[to]}`,
    );
    return getBooking(id, db);
  });
}

// ---------- report & CSV export ----------

export async function getMonthlyReport(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw validationError({ month: "กรุณาเลือกเดือนให้ถูกต้อง (ปี-เดือน)" });
  const [y, m] = month.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  const monthStartIso = new Date(`${month}-01T00:00:00+07:00`).toISOString();
  const monthEndIso = new Date(`${next}T00:00:00+07:00`).toISOString();

  const [rooms, bookings, turnaround] = await Promise.all([
    listRooms(),
    listBookingsBetween(`${month}-01`, next),
    getHousekeepingTurnaround(monthStartIso, monthEndIso),
  ]);
  const report = monthlyReport(month, rooms.length, bookings, rooms);
  return {
    ...report,
    turnaround: {
      avgMinutes: turnaround.avgMinutes,
      completedCount: turnaround.completedCount,
    },
  };
}

export async function exportMonthlyReportCsv(month: string): Promise<{ filename: string; csv: string }> {
  const report = await getMonthlyReport(month);
  const [y, m] = month.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  const [rooms, bookings] = await Promise.all([listRooms(), listBookingsBetween(`${month}-01`, next)]);
  const roomById = new Map(rooms.map((r) => [r.id, r]));

  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  const revPar = report.availableRoomNights ? Math.round(report.revenue / report.availableRoomNights) : 0;

  const headers = ["หมวด", "รายการ", "จำนวนการจอง / ห้อง", "คืนที่ขายได้", "อัตราเข้าพัก", "รายได้ (บาท)", "เฉลี่ยต่อคืน / รายละเอียด"];
  const rows: (string | number | null | undefined)[][] = [
    ["สรุปประจำเดือน", formatThaiMonth(month), `${report.roomCount} ห้อง`, report.soldRoomNights, pct(report.occupancy), report.revenue, `ADR ${Math.round(report.adr)} / RevPAR ${revPar}`],
    ["แยกสถานะรายได้", "รายได้เกิดขึ้นจริง (เช็คอิน/เช็คเอาท์แล้ว)", "", report.realizedRoomNights, "", report.realizedRevenue, ""],
    ["แยกสถานะรายได้", "ยอดจองล่วงหน้า (ยืนยันแล้ว)", "", report.upcomingRoomNights, "", report.upcomingRevenue, ""],
    [
      "ประสิทธิภาพแม่บ้าน",
      "เวลาทำความสะอาดเฉลี่ย",
      `${report.turnaround.completedCount} ครั้ง`,
      "",
      "",
      "",
      report.turnaround.avgMinutes != null ? `${report.turnaround.avgMinutes} นาที/ห้อง` : "ยังไม่มีข้อมูล",
    ],
    [],
    ["แยกตามประเภทห้อง", "ประเภท", "จำนวนห้อง", "คืนที่ขายได้", "อัตราเข้าพัก", "รายได้ (บาท)", "ADR (บาท)"],
    ...report.byRoomType.map((t) => [
      "ประเภทห้อง",
      t.type,
      t.roomCount,
      t.soldRoomNights,
      pct(t.occupancy),
      t.revenue,
      Math.round(t.adr),
    ]),
    [],
    ["แยกตามช่องทาง", "ช่องทาง", "จำนวนการจอง", "คืนที่ขายได้", "สัดส่วนรายได้", "รายได้ (บาท)", ""],
    ...report.bySource.map((s) => [
      "ช่องทาง",
      formatSource(s.source),
      s.bookings,
      s.roomNights,
      pct(report.revenue ? s.revenue / report.revenue : 0),
      s.revenue,
      "",
    ]),
    [],
    ["รายการจองในเดือน", "รหัสการจอง", "ห้อง / ประเภท", "ชื่อแขก", "เช็คอิน – เช็คเอาท์", "ยอดรวมตลอดพัก (บาท)", "ช่องทาง / สถานะ"],
    ...bookings.map((b) => {
      const rm = roomById.get(b.roomId);
      return [
        "การจอง",
        formatBookingRef(b.id),
        `${b.roomNumber ?? ""} (${rm?.type ?? ""})`,
        b.guestName,
        `${b.checkIn} ถึง ${b.checkOut}`,
        bookingTotal(b),
        `${formatSource(b.source)} · ${STATUS_LABEL[b.status]}`,
      ];
    }),
  ];

  return {
    filename: `mini-pms-report-${month}.csv`,
    csv: toCsv(headers, rows),
  };
}

// ---------- accounting receipts ----------

export async function listReceipts(): Promise<Receipt[]> {
  const rows = await getDb().query(`${RECEIPT_SELECT} ORDER BY rc.id DESC`);
  return rows.map(toReceipt);
}

export async function getReceipt(id: number, db: DbClient = getDb()): Promise<Receipt> {
  const r = await db.queryOne(`${RECEIPT_SELECT} WHERE rc.id = ?`, [id]);
  if (!r) throw notFound("ใบเสร็จนี้");
  return toReceipt(r);
}

/** The booking's current (not voided) receipt, if any. */
export async function getReceiptByBookingId(bookingId: number, db: DbClient = getDb()): Promise<Receipt | null> {
  const r = await db.queryOne(`${RECEIPT_SELECT} WHERE rc.booking_id = ? AND rc.voided_at IS NULL`, [bookingId]);
  return r ? toReceipt(r) : null;
}

/** Every receipt ever issued for a booking, voided ones included (newest first). */
export async function listReceiptsForBooking(bookingId: number): Promise<Receipt[]> {
  const rows = await getDb().query(`${RECEIPT_SELECT} WHERE rc.booking_id = ? ORDER BY rc.id DESC`, [bookingId]);
  return rows.map(toReceipt);
}

/**
 * Manager voids a receipt (refund, wrong payer, booking changed after payment). The receipt keeps its number and
 * stays visible marked "ยกเลิก" — numbers are never re-used — and the booking can then be cancelled or re-issued.
 */
export async function voidReceipt(id: number, rawReason: unknown, actor: Actor = SYSTEM_ACTOR): Promise<Receipt> {
  const reason = typeof rawReason === "string" ? rawReason.trim() : "";
  if (!reason) throw validationError({ reason: "กรุณาระบุเหตุผลที่ยกเลิกใบเสร็จ (เช่น คืนเงินแขก, ออกชื่อผิด)" });
  if (reason.length > 200) throw validationError({ reason: "เหตุผลยาวเกิน 200 ตัวอักษร" });
  return transaction(async (db) => {
    const current = await getReceipt(id, db);
    await lockBooking(db, current.bookingId);
    const rc = await getReceipt(id, db); // re-read after the lock
    if (rc.voidedAt) {
      throw new ApiError(409, "receipt_voided", `ใบเสร็จ ${rc.receiptNo} ถูกยกเลิกไปแล้ว`);
    }
    const now = new Date().toISOString();
    await db.execute("UPDATE receipts SET voided_at = ?, voided_by = ?, void_reason = ? WHERE id = ?", [
      now,
      actor.displayName,
      reason,
      id,
    ]);
    await recordAudit(
      db,
      actor,
      "receipt.void",
      "receipt",
      id,
      `ยกเลิกใบเสร็จ ${rc.receiptNo} ของ ${formatBookingRef(rc.bookingId)} ยอด ${formatTHB(rc.grandTotal)} — เหตุผล: ${reason}`,
    );
    return getReceipt(id, db);
  });
}

export async function issueReceipt(
  raw: Record<string, unknown>,
  today = todayInBangkok(),
  actor: Actor = SYSTEM_ACTOR,
): Promise<Receipt> {
  const p = parseReceiptInput(raw);
  if (!p.ok) throw validationError(p.errors);
  const v = p.value;
  try {
    return await transaction(async (db) => {
      // PostgreSQL: serialize receipt numbering so two clerks issuing at once never pick the same next number.
      // (SQLite's BEGIN IMMEDIATE already holds the write lock.)
      if (db.dialect === "postgres") await db.queryOne("SELECT pg_advisory_xact_lock(hashtext('mini_pms_receipt_no'))");
      await lockBooking(db, v.bookingId);
      const b = await getBooking(v.bookingId, db);
      if (b.status === "cancelled") {
        throw new ApiError(409, "invalid_transition", "ออกใบเสร็จให้การจองที่ยกเลิกแล้วไม่ได้");
      }
      const existing = await getReceiptByBookingId(b.id, db);
      if (existing) {
        throw new ApiError(409, "receipt_exists", `การจองนี้ออกใบเสร็จแล้ว (${existing.receiptNo})`, {
          details: { receiptId: existing.id, receiptNo: existing.receiptNo },
        });
      }
      const thaiYear = Number(today.slice(0, 4)) + 543;
      const prefix = `RCP-${thaiYear}-`;
      const last = await db.queryOne<{ receipt_no: string }>(
        // Longer number first: plain text order would put RCP-2569-10000 before RCP-2569-9999.
        "SELECT receipt_no FROM receipts WHERE receipt_no LIKE ? ORDER BY LENGTH(receipt_no) DESC, receipt_no DESC LIMIT 1",
        [`${prefix}%`],
      );
      const nextSeq = last ? Number(String(last.receipt_no).slice(prefix.length)) + 1 : 1;
      const receiptNo = `${prefix}${String(nextSeq).padStart(4, "0")}`;
      const stayNights = nights(b);
      const amounts = calculateReceiptAmounts(bookingTotal(b), v.includeVat);
      const now = new Date().toISOString();
      const room = await getRoom(b.roomId, db);
      const inserted = await db.queryOne<{ id: number }>(
        `INSERT INTO receipts (receipt_no, booking_id, payer_name, tax_id, payment_method, include_vat, nights, rate, subtotal, vat_amount, grand_total, issued_at,
                               guest_name, check_in, check_out, room_number, room_type)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
        [
          receiptNo,
          b.id,
          v.payerName,
          v.taxId,
          v.paymentMethod,
          v.includeVat ? 1 : 0,
          stayNights,
          b.rate,
          amounts.subtotal,
          amounts.vatAmount,
          amounts.grandTotal,
          now,
          b.guestName,
          b.checkIn,
          b.checkOut,
          room.number,
          room.type,
        ],
      );
      const receipt = await getReceipt(Number(inserted!.id), db);
      await recordAudit(
        db,
        actor,
        "receipt.issue",
        "receipt",
        receipt.id,
        `ออกใบเสร็จ ${receipt.receiptNo} สำหรับ ${formatBookingRef(b.id)} (${receipt.payerName}) ยอด ${formatTHB(receipt.grandTotal)}`,
      );
      return receipt;
    });
  } catch (e) {
    if (isUniqueViolation(e)) {
      throw new ApiError(409, "receipt_conflict", "มีการออกใบเสร็จพร้อมกันจากอีกเครื่อง กรุณากดออกใบเสร็จอีกครั้ง");
    }
    throw e;
  }
}

export async function exportReceiptsCsv(): Promise<{ filename: string; csv: string }> {
  const receipts = await listReceipts();
  const headers = [
    "เลขที่ใบเสร็จ",
    "วันที่ออก",
    "รหัสการจอง",
    "ห้อง",
    "ประเภทห้อง",
    "ผู้ชำระเงิน",
    "เลขประจำตัวผู้เสียภาษี",
    "วันเช็คอิน",
    "วันเช็คเอาท์",
    "จำนวนคืน",
    "ราคา/คืน (บาท)",
    "วิธีชำระเงิน",
    "มูลค่าก่อน VAT (บาท)",
    "VAT 7% (บาท)",
    "ยอดชำระสุทธิ (บาท)",
    "สถานะ",
    "ยกเลิกเมื่อ / โดย / เหตุผล",
  ];
  const rows = receipts.map((r) => [
    r.receiptNo,
    formatThaiDateOnly(r.issuedAt),
    formatBookingRef(r.bookingId),
    r.roomNumber ?? "",
    r.roomType ?? "",
    r.payerName,
    r.taxId,
    r.checkIn ?? "",
    r.checkOut ?? "",
    r.nights,
    r.rate,
    PAYMENT_METHOD_LABEL[r.paymentMethod],
    r.subtotal,
    r.vatAmount,
    r.grandTotal,
    r.voidedAt ? "ยกเลิกแล้ว" : "ใช้งาน",
    r.voidedAt ? `${formatThaiDateOnly(r.voidedAt)} / ${r.voidedBy} / ${r.voidReason}` : "",
  ]);
  return {
    filename: `mini-pms-receipts-${todayInBangkok()}.csv`,
    csv: toCsv(headers, rows),
  };
}

// ---------- OTA channels (Agoda / Booking.com iCal & Sync) ----------

/** Public feed for Agoda / Booking.com: found by an unguessable token, and shows only "Not available" blocks. */
export async function getRoomICalFeedByToken(token: string): Promise<{ room: Room; ics: string } | null> {
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  const row = await getDb().queryOne("SELECT * FROM rooms WHERE ical_token = ?", [token]);
  if (!row) return null;
  const room = toRoom(row);
  const rows = await getDb().query(`${BOOKING_SELECT} WHERE b.room_id = ? AND b.status <> 'cancelled' ORDER BY b.check_in`, [room.id]);
  return { room, ics: generateRoomICal(room, rows.map(toBooking), new Date(), { redact: true }) };
}

/** Tokens for the channel page (staff only). */
export async function listRoomICalTokens(): Promise<Record<number, string>> {
  const rows = await getDb().query<{ id: number; ical_token: string }>("SELECT id, ical_token FROM rooms");
  return Object.fromEntries(rows.map((r) => [Number(r.id), String(r.ical_token)]));
}

/** Issues a new feed link for a room; the old link stops working immediately. */
export async function rotateRoomICalToken(roomId: number, actor: Actor = SYSTEM_ACTOR): Promise<{ token: string }> {
  return transaction(async (db) => {
    const room = await getRoom(roomId, db);
    const token = randomToken();
    await db.execute("UPDATE rooms SET ical_token = ? WHERE id = ?", [token, roomId]);
    await recordAudit(db, actor, "room.ical_rotate", "room", roomId, `สร้างลิงก์ปฏิทิน iCal ใหม่ของห้อง ${room.number}`);
    return { token };
  });
}

export async function getRoomICalFeed(roomId: number): Promise<{ room: Room; ics: string }> {
  const [room, rows] = await Promise.all([
    getRoom(roomId),
    getDb().query(`${BOOKING_SELECT} WHERE b.room_id = ? AND b.status <> 'cancelled' ORDER BY b.check_in`, [roomId]),
  ]);
  return { room, ics: generateRoomICal(room, rows.map(toBooking)) };
}

export async function listChannelSyncLogs(limit = 50): Promise<ChannelSyncLog[]> {
  const rows = await getDb().query(
    `SELECT l.*, r.number AS room_number
     FROM channel_sync_logs l
     JOIN rooms r ON r.id = l.room_id
     ORDER BY l.id DESC
     LIMIT ?`,
    [limit],
  );
  return rows.map(toSyncLog);
}

interface SyncItem {
  externalRef: string;
  guestName: string;
  contact: string;
  guests: unknown;
  checkIn: string;
  checkOut: string;
  rate?: unknown;
  note: string;
}

export async function syncChannel(raw: Record<string, unknown>, actor: Actor = SYSTEM_ACTOR) {
  const channel = raw.channel;
  const roomId = Number(raw.roomId);
  const mode = raw.mode === "ical" ? "ical" : "booking";
  const errors: Record<string, string> = {};
  if (!isOtaChannel(channel)) errors.channel = "กรุณาเลือกช่องทางเป็น Agoda หรือ Booking.com";
  if (!Number.isInteger(roomId) || roomId <= 0) errors.roomId = "กรุณาเลือกห้อง";
  if (Object.keys(errors).length) throw validationError(errors);

  let items: SyncItem[] = [];
  if (mode === "ical") {
    const icsText = typeof raw.icsText === "string" ? raw.icsText : "";
    if (!icsText.trim()) throw validationError({ icsText: "กรุณาวางข้อมูลปฏิทิน (iCal) ที่คัดลอกมาจาก Agoda หรือ Booking.com" });
    const parsed = parseICalEvents(icsText);
    if (parsed.length === 0) {
      throw validationError({ icsText: "ไม่พบรายการจองในข้อมูลปฏิทินที่วาง กรุณาตรวจสอบข้อความอีกครั้ง" });
    }
    items = parsed.map((ev) => ({
      externalRef: ev.uid.slice(0, 80),
      guestName: ev.summary.slice(0, 100),
      contact: "",
      guests: 2,
      checkIn: ev.checkIn,
      checkOut: ev.checkOut,
      note: `รับจากปฏิทิน ${CHANNEL_LABEL[channel as OtaChannel]}`,
    }));
  } else {
    const b = (typeof raw.booking === "object" && raw.booking !== null && !Array.isArray(raw.booking)
      ? raw.booking
      : raw) as Record<string, unknown>;
    items = [
      {
        externalRef: typeof b.externalRef === "string" ? b.externalRef.trim().slice(0, 80) : "",
        guestName: typeof b.guestName === "string" ? b.guestName.trim() : "",
        contact: typeof b.contact === "string" ? b.contact.trim() : "",
        guests: b.guests ?? 2,
        checkIn: typeof b.checkIn === "string" ? b.checkIn.trim() : "",
        checkOut: typeof b.checkOut === "string" ? b.checkOut.trim() : "",
        rate: b.rate,
        note: typeof b.note === "string" ? b.note.trim() : "",
      },
    ];
  }

  return transaction(async (db) => {
    await lockRoom(db, roomId);
    const room = await getRoom(roomId, db);
    let imported = 0;
    let duplicates = 0;
    let conflicts = 0;
    let errorCount = 0;
    const insertedLogIds: number[] = [];
    const now = new Date().toISOString();

    const insertLog = async (
      ref: string,
      guestName: string,
      checkIn: string,
      checkOut: string,
      result: ChannelSyncLog["result"],
      message: string,
    ) => {
      const row = await db.queryOne<{ id: number }>(
        `INSERT INTO channel_sync_logs (channel, room_id, external_ref, guest_name, check_in, check_out, result, message, synced_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
        [channel, room.id, ref, guestName, checkIn, checkOut, result, message, now],
      );
      insertedLogIds.push(Number(row!.id));
    };

    for (const item of items) {
      const ref = item.externalRef;
      if (ref) {
        const dup = await db.queryOne(
          "SELECT id FROM bookings WHERE source = ? AND external_ref = ? AND status <> 'cancelled' LIMIT 1",
          [channel, ref],
        );
        if (dup) {
          duplicates++;
          await insertLog(
            ref,
            item.guestName || "ลูกค้าจากเว็บไซต์",
            item.checkIn,
            item.checkOut,
            "duplicate",
            `ข้ามรายการนี้ เนื่องจากหมายเลข ${ref} ถูกบันทึกในระบบไว้แล้ว`,
          );
          continue;
        }
      }

      const checked = parseBookingInput({
        roomId: room.id,
        guestName: item.guestName,
        contact: item.contact,
        guests: item.guests,
        checkIn: item.checkIn,
        checkOut: item.checkOut,
        rate: item.rate,
        source: channel,
        note: item.note,
      });

      if (!checked.ok) {
        errorCount++;
        const firstMsg = Object.values(checked.errors)[0];
        await insertLog(ref, item.guestName || "(ไม่มีชื่อ)", item.checkIn, item.checkOut, "error", firstMsg);
        continue;
      }

      const v = checked.value;
      try {
        const targetRoom = await getRoomForBooking(db, v.roomId);
        await assertNoOverlap(db, v.roomId, v.checkIn, v.checkOut);
        const noteText = ref && !v.note.includes(ref) ? (v.note ? `${v.note} (${ref})` : `หมายเลขการจอง: ${ref}`) : v.note;
        await db.execute(
          `INSERT INTO bookings (room_id, guest_name, contact, guests, check_in, check_out, rate, source, note, status, created_at, external_ref)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?)`,
          [v.roomId, v.guestName, v.contact, v.guests, v.checkIn, v.checkOut, v.rate ?? targetRoom.rate, channel, noteText.slice(0, 500), now, ref],
        );
        imported++;
        await insertLog(
          ref,
          v.guestName,
          v.checkIn,
          v.checkOut,
          "imported",
          `บันทึกการจองห้อง ${room.number} เรียบร้อยแล้ว (${formatThaiDate(v.checkIn)} – ${formatThaiDate(v.checkOut)})`,
        );
      } catch (e) {
        if (e instanceof ApiError) {
          conflicts++;
          await insertLog(ref, v.guestName, v.checkIn, v.checkOut, "conflict", e.message);
        } else {
          throw e;
        }
      }
    }

    await recordAudit(
      db,
      actor,
      "channel.sync",
      "channel",
      room.id,
      `ซิงก์ ${CHANNEL_LABEL[channel as OtaChannel]} ห้อง ${room.number}: บันทึก ${imported}, ชน ${conflicts}, ซ้ำ ${duplicates}`,
    );

    const logs: ChannelSyncLog[] = [];
    for (const logId of insertedLogIds) {
      const row = await db.queryOne(
        "SELECT l.*, r.number AS room_number FROM channel_sync_logs l JOIN rooms r ON r.id = l.room_id WHERE l.id = ?",
        [logId],
      );
      if (row) logs.push(toSyncLog(row));
    }
    return { imported, duplicates, conflicts, errors: errorCount, logs };
  });
}

// ---------- public direct booking (guest website /book) ----------

export interface PublicRoomTypeAvailability {
  type: string;
  availableCount: number;
  rate: number;
  nights: number;
  total: number;
}

export async function searchPublicAvailability(q: {
  checkIn?: string | null;
  checkOut?: string | null;
}): Promise<PublicRoomTypeAvailability[]> {
  const free = await searchAvailable({ checkIn: q.checkIn, checkOut: q.checkOut });
  const grouped = new Map<string, PublicRoomTypeAvailability>();
  for (const r of free) {
    const cur = grouped.get(r.type);
    if (!cur) {
      grouped.set(r.type, { type: r.type, availableCount: 1, rate: r.rate, nights: r.nights, total: r.total });
    } else {
      cur.availableCount += 1;
      if (r.rate < cur.rate) {
        cur.rate = r.rate;
        cur.total = r.total;
      }
    }
  }
  return [...grouped.values()].sort((a, b) => a.rate - b.rate);
}

export async function createPublicBooking(raw: Record<string, unknown>): Promise<Booking> {
  const p = parsePublicBookingInput(raw);
  if (!p.ok) throw validationError(p.errors);
  const v = p.value;
  try {
    return await transaction(async (db) => {
      await lockRoomsByType(db, v.roomType);
      const rows = await db.query(
        `SELECT * FROM rooms
         WHERE type = ? AND status <> 'out_of_order'
           AND NOT EXISTS (
             SELECT 1 FROM bookings b
             WHERE b.room_id = rooms.id AND b.status <> 'cancelled'
               AND b.check_in < ? AND ? < b.check_out
           )`,
        [v.roomType, v.checkOut, v.checkIn],
      );

      const candidates = rows.map(toRoom).sort((a, b) => {
        const cleanDiff = (a.status === "clean" ? 0 : 1) - (b.status === "clean" ? 0 : 1);
        if (cleanDiff !== 0) return cleanDiff;
        return compareRoomNumber(a.number, b.number);
      });

      const room = candidates[0];
      if (!room) {
        throw new ApiError(
          409,
          "no_room_available",
          `ห้องประเภท ${v.roomType} เต็มแล้วในช่วง ${formatThaiDate(v.checkIn)} – ${formatThaiDate(v.checkOut)} กรุณาเลือกประเภทห้องหรือวันที่อื่น`,
        );
      }

      await assertNoOverlap(db, room.id, v.checkIn, v.checkOut);
      const inserted = await db.queryOne<{ id: number }>(
        `INSERT INTO bookings (room_id, guest_name, contact, guests, check_in, check_out, rate, source, note, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'direct-web', ?, 'confirmed', ?) RETURNING id`,
        [room.id, v.guestName, v.contact, v.guests, v.checkIn, v.checkOut, room.rate, v.note, new Date().toISOString()],
      );
      const created = await getBooking(Number(inserted!.id), db);
      await recordAudit(
        db,
        GUEST_ACTOR,
        "booking.public",
        "booking",
        created.id,
        `ลูกค้าจองตรงผ่านเว็บ ${formatBookingRef(created.id)} ห้อง ${created.roomNumber} (${created.guestName}) ${formatThaiDate(created.checkIn)} – ${formatThaiDate(created.checkOut)}`,
      );
      return created;
    });
  } catch (e) {
    return mapDbError(e);
  }
}

// ---------- legacy Excel / CSV 2-step booking migration (manager-only) ----------

export interface ImportPreviewItem {
  line: number;
  status: "ready" | "conflict" | "error";
  roomId?: number;
  roomNumber: string;
  roomType?: string;
  guestName: string;
  contact: string;
  guests: number;
  checkIn: string;
  checkOut: string;
  nights: number;
  rate: number;
  total: number;
  source: string;
  note: string;
  reason: string;
}

export interface ImportPreviewResult {
  total: number;
  readyCount: number;
  conflictCount: number;
  errorCount: number;
  items: ImportPreviewItem[];
}

export interface ImportCommitResult {
  total: number;
  imported: number;
  conflicts: { line: number; roomNumber: string; guestName: string; reason: string }[];
  errors: { line: number; roomNumber: string; guestName: string; reason: string }[];
}

/**
 * Step 1 (Dry-run preview): validates every spreadsheet row against existing DB bookings AND
 * earlier valid rows in the same file without writing anything to the database.
 */
export async function previewLegacyImport(rawRows: RawImportRow[]): Promise<ImportPreviewResult> {
  const [rooms, existingBookings] = await Promise.all([listRooms(), listBookings()]);
  const roomByNumber = new Map(rooms.map((r) => [r.number.toLowerCase(), r]));
  const simulated: (Booking & { _importLine?: number })[] = [...existingBookings];
  let simId = -1;

  const items: ImportPreviewItem[] = [];
  let readyCount = 0;
  let conflictCount = 0;
  let errorCount = 0;

  for (const row of rawRows) {
    const room = roomByNumber.get(row.roomNumber.toLowerCase());
    const checkIn = parseFlexibleDate(row.checkIn) ?? "";
    const checkOut = parseFlexibleDate(row.checkOut) ?? "";
    const guestsNum = row.guests !== "" ? Number(row.guests) : 2;
    const rateNum = row.rate !== "" ? Number(row.rate) : undefined;

    if (!room) {
      errorCount++;
      items.push({
        line: row.line,
        status: "error",
        roomNumber: row.roomNumber || "-",
        guestName: row.guestName || "-",
        contact: row.contact,
        guests: Number.isFinite(guestsNum) ? guestsNum : 2,
        checkIn,
        checkOut,
        nights: 0,
        rate: rateNum ?? 0,
        total: 0,
        source: row.source,
        note: row.note,
        reason: `ไม่พบห้อง "${row.roomNumber || "(ว่าง)"}" ในระบบ`,
      });
      continue;
    }

    if (!checkIn || !checkOut) {
      errorCount++;
      items.push({
        line: row.line,
        status: "error",
        roomId: room.id,
        roomNumber: room.number,
        roomType: room.type,
        guestName: row.guestName || "-",
        contact: row.contact,
        guests: Number.isFinite(guestsNum) ? guestsNum : 2,
        checkIn,
        checkOut,
        nights: 0,
        rate: rateNum ?? room.rate,
        total: 0,
        source: row.source,
        note: row.note,
        reason: `รูปแบบวันที่ไม่ถูกต้อง (เข้า: "${String(row.checkIn || "")}", ออก: "${String(row.checkOut || "")}")`,
      });
      continue;
    }

    const parsed = parseBookingInput({
      roomId: room.id,
      guestName: row.guestName,
      contact: row.contact,
      guests: guestsNum,
      checkIn,
      checkOut,
      rate: rateNum,
      source: row.source,
      note: row.note,
    });

    if (!parsed.ok) {
      errorCount++;
      items.push({
        line: row.line,
        status: "error",
        roomId: room.id,
        roomNumber: room.number,
        roomType: room.type,
        guestName: row.guestName || "-",
        contact: row.contact,
        guests: Number.isFinite(guestsNum) ? guestsNum : 2,
        checkIn,
        checkOut,
        nights: 0,
        rate: rateNum ?? room.rate,
        total: 0,
        source: row.source,
        note: row.note,
        reason: Object.values(parsed.errors).join(" · "),
      });
      continue;
    }

    const v = parsed.value;
    const effectiveRate = v.rate ?? room.rate;
    const stayNights = nights(v);
    const total = stayNights * effectiveRate;

    if (room.status === "out_of_order") {
      errorCount++;
      items.push({
        line: row.line,
        status: "error",
        roomId: room.id,
        roomNumber: room.number,
        roomType: room.type,
        guestName: v.guestName,
        contact: v.contact,
        guests: v.guests,
        checkIn: v.checkIn,
        checkOut: v.checkOut,
        nights: stayNights,
        rate: effectiveRate,
        total,
        source: v.source,
        note: v.note,
        reason: `ห้อง ${room.number} ปิดซ่อมอยู่`,
      });
      continue;
    }

    const clashes = findConflicts({ roomId: room.id, checkIn: v.checkIn, checkOut: v.checkOut }, simulated) as (Booking & {
      _importLine?: number;
    })[];
    if (clashes.length > 0) {
      const c = clashes[0];
      conflictCount++;
      const where = c._importLine ? `ชนกับบรรทัดที่ ${c._importLine} ในไฟล์เดียวกัน` : "ชนกับการจองที่มีอยู่ในระบบ";
      items.push({
        line: row.line,
        status: "conflict",
        roomId: room.id,
        roomNumber: room.number,
        roomType: room.type,
        guestName: v.guestName,
        contact: v.contact,
        guests: v.guests,
        checkIn: v.checkIn,
        checkOut: v.checkOut,
        nights: stayNights,
        rate: effectiveRate,
        total,
        source: v.source,
        note: v.note,
        reason: `${where}: ห้อง ${room.number} ช่วง ${formatThaiDate(c.checkIn)} – ${formatThaiDate(c.checkOut)} (${c.guestName})`,
      });
      continue;
    }

    readyCount++;
    items.push({
      line: row.line,
      status: "ready",
      roomId: room.id,
      roomNumber: room.number,
      roomType: room.type,
      guestName: v.guestName,
      contact: v.contact,
      guests: v.guests,
      checkIn: v.checkIn,
      checkOut: v.checkOut,
      nights: stayNights,
      rate: effectiveRate,
      total,
      source: v.source,
      note: v.note,
      reason: "",
    });
    simulated.push({
      id: simId--,
      roomId: room.id,
      roomNumber: room.number,
      guestName: v.guestName,
      contact: v.contact,
      guests: v.guests,
      checkIn: v.checkIn,
      checkOut: v.checkOut,
      rate: effectiveRate,
      source: v.source,
      note: v.note,
      status: "confirmed",
      createdAt: "",
      _importLine: row.line,
    });
  }

  return { total: rawRows.length, readyCount, conflictCount, errorCount, items };
}

/**
 * Step 2 (Commit): re-validates every row and saves clean bookings through the 3-layer
 * anti-double-booking rules, then writes one clean batch summary into audit_logs.
 */
export async function commitLegacyImport(
  rows: unknown[],
  actor: Actor = SYSTEM_ACTOR,
  filename = "",
): Promise<ImportCommitResult> {
  const rooms = await listRooms();
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const roomByNumber = new Map(rooms.map((r) => [r.number.toLowerCase(), r]));

  const result: ImportCommitResult = {
    total: rows.length,
    imported: 0,
    conflicts: [],
    errors: [],
  };

  for (const [index, rawRow] of rows.entries()) {
    const row = normalizeCommitRow(rawRow, index);
    if (!row.ok) {
      result.errors.push({ line: row.line, roomNumber: "-", guestName: "-", reason: row.reason });
      continue;
    }
    const guestLabel = row.guestName || "-";
    try {
      const resolvedRoom =
        (row.roomId != null ? roomById.get(row.roomId) : undefined) ??
        (row.roomNumber ? roomByNumber.get(row.roomNumber.toLowerCase()) : undefined);
      const roomLabel = resolvedRoom?.number ?? (row.roomNumber || "-");
      if (!resolvedRoom) {
        result.errors.push({ line: row.line, roomNumber: roomLabel, guestName: guestLabel, reason: `ไม่พบห้อง "${roomLabel}" ในระบบ` });
        continue;
      }

      const checkIn = parseFlexibleDate(row.checkIn);
      const checkOut = parseFlexibleDate(row.checkOut);
      if (!checkIn || !checkOut) {
        result.errors.push({ line: row.line, roomNumber: resolvedRoom.number, guestName: guestLabel, reason: "รูปแบบวันที่ไม่ถูกต้อง" });
        continue;
      }

      try {
        await createBooking(
          {
            roomId: resolvedRoom.id,
            guestName: row.guestName,
            contact: row.contact,
            guests: row.guests ?? 2,
            checkIn,
            checkOut,
            rate: row.rate === "" ? undefined : row.rate,
            source: row.source || "other",
            note: row.note,
          },
          actor,
          "booking.import",
          true, // batch-audited below instead of flooding audit_logs with 400 rows
        );
        result.imported++;
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          result.conflicts.push({ line: row.line, roomNumber: resolvedRoom.number, guestName: guestLabel, reason: e.message });
        } else if (e instanceof ApiError) {
          const msg = e.fields ? Object.values(e.fields).join(" · ") : e.message;
          result.errors.push({ line: row.line, roomNumber: resolvedRoom.number, guestName: guestLabel, reason: msg });
        } else {
          throw e;
        }
      }
    } catch (e) {
      // Unexpected (DB down, bug): log the details on the server, show the user a plain message only.
      console.error(`[import] line ${row.line} failed`, e);
      result.errors.push({
        line: row.line,
        roomNumber: row.roomNumber || "-",
        guestName: guestLabel,
        reason: "บันทึกแถวนี้ไม่สำเร็จ กรุณาลองใหม่",
      });
    }
  }

  const label = filename ? ` (${filename})` : "";
  await recordAudit(
    getDb(),
    actor,
    "booking.import",
    "booking",
    null,
    `ย้ายการจองจาก Excel/CSV${label}: นำเข้าสำเร็จ ${result.imported} รายการ, ชนกัน ${result.conflicts.length}, ข้อมูลผิด ${result.errors.length}`,
  );

  return result;
}
