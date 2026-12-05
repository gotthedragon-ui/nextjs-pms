// Pure business rules — no imports, so they run the same in the browser (form validation),
// in the API (server validation) and in `node --test`.

export type RoomStatus = "clean" | "dirty" | "out_of_order";
export type BookingStatus = "confirmed" | "checked_in" | "checked_out" | "cancelled";

export interface Room {
  id: number;
  number: string;
  type: string;
  rate: number; // ราคาต่อคืน (บาท)
  status: RoomStatus; // housekeeping status
  statusUpdatedAt: string;
}

export interface Booking {
  id: number;
  roomId: number;
  roomNumber?: string;
  guestName: string;
  contact: string; // เบอร์โทร / อีเมล
  guests: number;
  checkIn: string; // YYYY-MM-DD
  checkOut: string; // YYYY-MM-DD — the day the guest leaves (not charged)
  rate: number; // per night, copied from the room when booked
  source: string;
  note: string;
  status: BookingStatus;
  createdAt: string;
  checkedInAt?: string | null;
  checkedOutAt?: string | null;
  externalRef?: string;
  /** Web (direct-web) bookings: when staff phoned the guest to confirm it is real. */
  verifiedAt?: string | null;
}

export type PaymentMethod = "cash" | "transfer" | "promptpay" | "card";
export type OtaChannel = "agoda" | "booking.com";
export type StaffRole = "manager" | "reception" | "housekeeping";

export interface SessionUser {
  id: number;
  username: string;
  displayName: string;
  role: StaffRole;
  /** Set for accounts still on their initial password: they may only open the change-password page. */
  mustChangePassword?: boolean;
  /** users.session_version when the cookie was issued; a cookie with an older number is refused. */
  sessionVersion?: number;
}

export const MIN_PASSWORD_LENGTH = 8;

/** Rules for a staff member's new password (shared by the form and the API). */
export function validateNewPassword(next: unknown, username: string): string | null {
  if (typeof next !== "string" || next.length < MIN_PASSWORD_LENGTH) return `รหัสผ่านใหม่ต้องยาวอย่างน้อย ${MIN_PASSWORD_LENGTH} ตัวอักษร`;
  if (next.length > 200) return "รหัสผ่านยาวเกินไป";
  if (next === "1234" || /^(\d)\1+$/.test(next) || next.toLowerCase().includes(username.toLowerCase())) {
    return "รหัสผ่านนี้เดาง่ายเกินไป กรุณาตั้งใหม่";
  }
  return null;
}

export interface AuditLog {
  id: number;
  actorUsername: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: "booking" | "room" | "receipt" | "channel" | "auth";
  entityId: number | null;
  summary: string;
  createdAt: string;
}

export interface HousekeepingTurnaround {
  avgMinutes: number | null;
  completedCount: number;
  completedTodayCount: number;
}

export interface Receipt {
  id: number;
  receiptNo: string;
  bookingId: number;
  roomNumber?: string;
  roomType?: string;
  guestName?: string;
  checkIn?: string;
  checkOut?: string;
  payerName: string;
  taxId: string;
  paymentMethod: PaymentMethod;
  includeVat: boolean;
  nights: number;
  rate: number;
  subtotal: number;
  vatAmount: number;
  grandTotal: number;
  issuedAt: string;
  /** Set when a manager voided this receipt (refund / correction); the number stays used, never re-issued. */
  voidedAt: string | null;
  voidedBy: string;
  voidReason: string;
}

export interface ChannelSyncLog {
  id: number;
  channel: OtaChannel;
  roomId: number;
  roomNumber?: string;
  externalRef: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  result: "imported" | "duplicate" | "conflict" | "error";
  message: string;
  syncedAt: string;
}

export const ROOM_TYPES = [
  { type: "Standard", rate: 1200 },
  { type: "Deluxe", rate: 1800 },
  { type: "Suite", rate: 3500 },
] as const;

export const SOURCES = ["walk-in", "phone", "line", "email", "direct-web", "agoda", "booking.com", "other"] as const;

export const SOURCE_LABEL: Record<string, string> = {
  "walk-in": "หน้าเคาน์เตอร์ (Walk-in)",
  phone: "โทรศัพท์",
  line: "LINE",
  email: "อีเมล",
  "direct-web": "เว็บไซต์โรงแรม",
  agoda: "Agoda",
  "booking.com": "Booking.com",
  other: "ช่องทางอื่น",
};

export function formatSource(source: string): string {
  return SOURCE_LABEL[source] ?? source;
}

export function formatBookingRef(id: number): string {
  return `#BK-${String(id).padStart(5, "0")}`;
}

export const PAYMENT_METHODS: readonly PaymentMethod[] = ["cash", "transfer", "promptpay", "card"] as const;

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: "เงินสด",
  transfer: "โอนเงิน",
  promptpay: "QR PromptPay",
  card: "บัตรเครดิต/เดบิต",
};

export const CHANNEL_LABEL: Record<OtaChannel, string> = {
  agoda: "Agoda",
  "booking.com": "Booking.com",
};

export const SYNC_RESULT_LABEL: Record<ChannelSyncLog["result"], string> = {
  imported: "บันทึกสำเร็จ",
  duplicate: "มีข้อมูลแล้ว (ข้าม)",
  conflict: "ห้องไม่ว่าง (ชนการจองเดิม)",
  error: "ข้อมูลไม่ถูกต้อง",
};

export const STATUS_LABEL: Record<BookingStatus, string> = {
  confirmed: "ยืนยันแล้ว",
  checked_in: "เช็คอิน",
  checked_out: "เช็คเอาท์",
  cancelled: "ยกเลิก",
};

export const ROOM_STATUS_LABEL: Record<RoomStatus, string> = {
  clean: "สะอาด",
  dirty: "รอทำความสะอาด",
  out_of_order: "ปิดซ่อม",
};

export const STAFF_ROLE_LABEL: Record<StaffRole, string> = {
  manager: "ผู้จัดการ",
  reception: "พนักงานต้อนรับ",
  housekeeping: "แม่บ้าน",
};

export function isStaffRole(s: unknown): s is StaffRole {
  return s === "manager" || s === "reception" || s === "housekeeping";
}

export const AUDIT_ACTION_LABEL: Record<string, string> = {
  "booking.create": "สร้างการจอง",
  "booking.update": "แก้ไขการจอง",
  "booking.status": "เปลี่ยนสถานะการจอง",
  "booking.public": "ลูกค้าจองตรงผ่านเว็บ",
  "booking.import": "ย้ายการจองจากไฟล์ CSV",
  "booking.verify": "โทรยืนยันการจองผ่านเว็บ",
  "room.create": "เพิ่มห้องพัก",
  "room.update": "แก้ไขห้องพัก",
  "room.delete": "ลบห้องพัก",
  "room.status": "เปลี่ยนสถานะห้องพัก",
  "room.ical_rotate": "สร้างลิงก์ปฏิทิน iCal ใหม่",
  "receipt.issue": "ออกใบเสร็จรับเงิน",
  "receipt.void": "ยกเลิกใบเสร็จ",
  "channel.sync": "ซิงก์ Agoda / Booking",
  "auth.login": "เข้าสู่ระบบ",
  "auth.password": "เปลี่ยนรหัสผ่าน",
};

export function canRoleAccessPath(role: StaffRole, pathname: string): boolean {
  if (pathname === "/book" || pathname.startsWith("/book/") || pathname === "/login") return true;
  if (role === "manager") return true;
  if (role === "housekeeping") {
    return pathname === "/housekeeping" || pathname.startsWith("/housekeeping/");
  }
  if (pathname === "/reports" || pathname.startsWith("/reports/")) return false;
  if (pathname === "/rooms" || pathname.startsWith("/rooms/")) return false;
  if (pathname === "/audit" || pathname.startsWith("/audit/")) return false;
  if (pathname === "/import" || pathname.startsWith("/import/")) return false;
  return true;
}

export function homePathForRole(role: StaffRole): string {
  return role === "housekeeping" ? "/housekeeping" : "/";
}

// Internal path only: "/word/word?query". No "//", no backslash (browsers read "/\\" as "//"), no scheme,
// no percent-encoding in the path, no control characters.
const SAFE_NEXT_PATH = /^\/(?!\/)[A-Za-z0-9\-._~/]*(\?[A-Za-z0-9\-._~=&%]*)?$/;

/** Where to go after login: the requested page if it is a safe internal path this role may open, else the role's home. */
export function safeNextPath(raw: unknown, role: StaffRole): string {
  const home = homePathForRole(role);
  if (typeof raw !== "string" || raw.length > 200 || raw.includes("\\") || !SAFE_NEXT_PATH.test(raw)) return home;
  const pathOnly = raw.split("?")[0];
  if (pathOnly === "/login") return home;
  return canRoleAccessPath(role, pathOnly) ? raw : home;
}

export const MAX_NIGHTS = 60;
export const MAX_GUESTS = 10;

// ---------- dates (UTC math on YYYY-MM-DD strings — no timezone drift) ----------

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidISODate(s: unknown): s is string {
  if (typeof s !== "string" || !ISO_RE.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function addDays(iso: string, n: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function diffDays(from: string, to: string): number {
  return Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86_400_000);
}

export function todayInBangkok(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

// ---------- pricing & overlap ----------

/** Nights charged: check-in 24, check-out 27 → 3 nights (24, 25, 26). */
export function nights(b: { checkIn: string; checkOut: string }): number {
  return diffDays(b.checkIn, b.checkOut);
}

export function bookingTotal(b: { checkIn: string; checkOut: string; rate: number }): number {
  return nights(b) * b.rate;
}

export function blocksRoom(b: { status: BookingStatus }): boolean {
  return b.status !== "cancelled";
}

/** Half-open [checkIn, checkOut): one guest leaving on the 12th and the next arriving on the 12th do not clash. */
export function overlaps(a: { checkIn: string; checkOut: string }, b: { checkIn: string; checkOut: string }): boolean {
  return a.checkIn < b.checkOut && b.checkIn < a.checkOut;
}

export function findConflicts(
  input: { roomId: number; checkIn: string; checkOut: string },
  existing: Booking[],
  ignoreId?: number,
): Booking[] {
  return existing.filter(
    (b) => b.id !== ignoreId && b.roomId === input.roomId && blocksRoom(b) && overlaps(input, b),
  );
}

export function availableRooms(
  rooms: Room[],
  bookings: Booking[],
  q: { checkIn: string; checkOut: string; type?: string; ignoreBookingId?: number },
): Room[] {
  return rooms.filter(
    (r) =>
      r.status !== "out_of_order" &&
      (!q.type || r.type === q.type) &&
      findConflicts({ roomId: r.id, checkIn: q.checkIn, checkOut: q.checkOut }, bookings, q.ignoreBookingId).length === 0,
  );
}

export function bookingOn(roomId: number, date: string, bookings: Booking[]): Booking | undefined {
  return bookings.find((b) => b.roomId === roomId && blocksRoom(b) && b.checkIn <= date && date < b.checkOut);
}

// ---------- validation (shared by the form and the API) ----------

export type FieldErrors = Record<string, string>;

export interface BookingInput {
  roomId: number;
  guestName: string;
  contact: string;
  guests: number;
  checkIn: string;
  checkOut: string;
  rate?: number;
  source: string;
  note: string;
}

export function validateDates(checkIn: unknown, checkOut: unknown): FieldErrors {
  const e: FieldErrors = {};
  if (!isValidISODate(checkIn)) e.checkIn = "กรุณาเลือกวันเช็คอินให้ถูกต้อง";
  if (!isValidISODate(checkOut)) e.checkOut = "กรุณาเลือกวันเช็คเอาท์ให้ถูกต้อง";
  if (!e.checkIn && !e.checkOut) {
    const n = diffDays(checkIn as string, checkOut as string);
    if (n < 1) e.checkOut = "วันเช็คเอาท์ต้องหลังวันเช็คอินอย่างน้อย 1 คืน";
    else if (n > MAX_NIGHTS) e.checkOut = `พักได้ไม่เกิน ${MAX_NIGHTS} คืนต่อการจอง`;
  }
  return e;
}

const toInt = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);
const toStr = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Normalises untrusted input (JSON body or form) and returns either the clean value or field errors. */
export function parseBookingInput(raw: Record<string, unknown>):
  | { ok: true; value: BookingInput }
  | { ok: false; errors: FieldErrors } {
  const errors: FieldErrors = {};
  const roomId = toInt(raw.roomId);
  const guests = raw.guests === undefined ? 1 : toInt(raw.guests);
  const rate = raw.rate === undefined || raw.rate === null || raw.rate === "" ? undefined : toInt(raw.rate);
  const value: BookingInput = {
    roomId,
    guestName: toStr(raw.guestName),
    contact: toStr(raw.contact),
    guests,
    checkIn: toStr(raw.checkIn),
    checkOut: toStr(raw.checkOut),
    rate,
    source: toStr(raw.source) || "walk-in",
    note: toStr(raw.note),
  };
  if (!Number.isInteger(roomId) || roomId <= 0) errors.roomId = "กรุณาเลือกห้อง";
  if (!value.guestName) errors.guestName = "กรุณากรอกชื่อแขก";
  else if (value.guestName.length > 100) errors.guestName = "ชื่อแขกยาวเกิน 100 ตัวอักษร";
  if (value.contact.length > 100) errors.contact = "เบอร์โทร/อีเมลยาวเกิน 100 ตัวอักษร";
  if (!Number.isInteger(guests) || guests < 1 || guests > MAX_GUESTS) errors.guests = `จำนวนผู้เข้าพักต้องเป็น 1–${MAX_GUESTS} คน`;
  if (rate !== undefined && (!Number.isInteger(rate) || rate < 0 || rate > 1_000_000)) errors.rate = "ราคาต่อคืนต้องเป็นจำนวนเต็มบาท 0–1,000,000";
  if (value.source.length > 50) errors.source = "ช่องทางยาวเกิน 50 ตัวอักษร";
  if (value.note.length > 500) errors.note = "หมายเหตุยาวเกิน 500 ตัวอักษร";
  Object.assign(errors, validateDates(value.checkIn, value.checkOut));
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value };
}

export interface RoomInput {
  number: string;
  type: string;
  rate: number;
}

export function parseRoomInput(raw: Record<string, unknown>, partial = false):
  | { ok: true; value: Partial<RoomInput> }
  | { ok: false; errors: FieldErrors } {
  const errors: FieldErrors = {};
  const value: Partial<RoomInput> = {};
  if (!partial || raw.number !== undefined) {
    value.number = toStr(raw.number);
    if (!/^[0-9A-Za-z-]{1,10}$/.test(value.number)) errors.number = "เลขห้องต้องเป็นตัวเลข/ตัวอักษร 1–10 ตัว";
  }
  if (!partial || raw.type !== undefined) {
    value.type = toStr(raw.type);
    if (!value.type || value.type.length > 30) errors.type = "กรุณากรอกประเภทห้อง (ไม่เกิน 30 ตัวอักษร)";
  }
  if (!partial || raw.rate !== undefined) {
    value.rate = toInt(raw.rate);
    if (!Number.isInteger(value.rate) || value.rate < 0 || value.rate > 1_000_000) errors.rate = "ราคาต่อคืนต้องเป็นจำนวนเต็มบาท 0–1,000,000";
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value };
}

export interface ReceiptInput {
  bookingId: number;
  payerName: string;
  taxId: string;
  paymentMethod: PaymentMethod;
  includeVat: boolean;
}

export function isPaymentMethod(s: unknown): s is PaymentMethod {
  return typeof s === "string" && (PAYMENT_METHODS as readonly string[]).includes(s);
}

export function isOtaChannel(s: unknown): s is OtaChannel {
  return s === "agoda" || s === "booking.com";
}

export function parseReceiptInput(raw: Record<string, unknown>):
  | { ok: true; value: ReceiptInput }
  | { ok: false; errors: FieldErrors } {
  const errors: FieldErrors = {};
  const bookingId = toInt(raw.bookingId);
  const payerName = toStr(raw.payerName);
  const taxId = toStr(raw.taxId);
  const paymentMethod = raw.paymentMethod;
  const includeVat = raw.includeVat === true || raw.includeVat === "true" || raw.includeVat === 1;

  if (!Number.isInteger(bookingId) || bookingId <= 0) errors.bookingId = "ไม่พบเลขที่การจอง";
  if (!payerName) errors.payerName = "กรุณากรอกชื่อผู้ชำระเงิน / ชื่อบนใบเสร็จ";
  else if (payerName.length > 120) errors.payerName = "ชื่อผู้ชำระเงินยาวเกิน 120 ตัวอักษร";
  if (taxId.length > 20) errors.taxId = "เลขประจำตัวผู้เสียภาษียาวเกิน 20 ตัวอักษร";
  if (!isPaymentMethod(paymentMethod)) errors.paymentMethod = "กรุณาเลือกวิธีชำระเงิน";

  return Object.keys(errors).length
    ? { ok: false, errors }
    : { ok: true, value: { bookingId, payerName, taxId, paymentMethod: paymentMethod as PaymentMethod, includeVat } };
}

/**
 * Calculates receipt totals in whole THB.
 * When includeVat is true, room total is VAT-inclusive (standard Thai boutique hotel pricing):
 * vatAmount = round(total * 7 / 107), subtotal = total - vatAmount, so subtotal + vatAmount === grandTotal.
 */
export function calculateReceiptAmounts(total: number, includeVat: boolean): { subtotal: number; vatAmount: number; grandTotal: number } {
  const grandTotal = Math.max(0, Math.round(total));
  if (!includeVat) return { subtotal: grandTotal, vatAmount: 0, grandTotal };
  const vatAmount = Math.round((grandTotal * 7) / 107);
  return { subtotal: grandTotal - vatAmount, vatAmount, grandTotal };
}

export interface PublicBookingInput {
  roomType: string;
  guestName: string;
  contact: string;
  guests: number;
  checkIn: string;
  checkOut: string;
  note: string;
}

export const MAX_PUBLIC_NIGHTS = 14;
export const MAX_PUBLIC_DAYS_AHEAD = 365;

/** A Thai/international phone number (8–15 digits, optional +, spaces or dashes) or an e-mail address. */
export function isValidContact(s: string): boolean {
  if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return true;
  const digits = s.replace(/[\s\-()]/g, "");
  return /^\+?\d{8,15}$/.test(digits);
}

/** Guest web booking: stricter than staff entry (contact format, 14 nights, from today up to 365 days ahead). */
export function parsePublicBookingInput(raw: Record<string, unknown>, today = todayInBangkok()):
  | { ok: true; value: PublicBookingInput }
  | { ok: false; errors: FieldErrors } {
  const errors: FieldErrors = {};
  const roomType = toStr(raw.roomType);
  const guestName = toStr(raw.guestName);
  const contact = toStr(raw.contact);
  const guests = raw.guests === undefined ? 2 : toInt(raw.guests);
  const checkIn = toStr(raw.checkIn);
  const checkOut = toStr(raw.checkOut);
  const note = toStr(raw.note);

  if (!roomType || roomType.length > 30) errors.roomType = "กรุณาเลือกประเภทห้อง";
  if (!guestName) errors.guestName = "กรุณากรอกชื่อ-นามสกุลผู้เข้าพัก";
  else if (guestName.length > 100) errors.guestName = "ชื่อผู้เข้าพักยาวเกิน 100 ตัวอักษร";
  if (!contact) errors.contact = "กรุณากรอกเบอร์โทรหรืออีเมลสำหรับยืนยันการจอง";
  else if (contact.length > 100) errors.contact = "เบอร์โทร/อีเมลยาวเกิน 100 ตัวอักษร";
  else if (!isValidContact(contact)) errors.contact = "กรุณากรอกเบอร์โทร (เช่น 081-234-5678) หรืออีเมลที่ติดต่อได้";
  if (!Number.isInteger(guests) || guests < 1 || guests > MAX_GUESTS) errors.guests = `จำนวนผู้เข้าพักต้องเป็น 1–${MAX_GUESTS} คน`;
  if (note.length > 500) errors.note = "หมายเหตุยาวเกิน 500 ตัวอักษร";
  Object.assign(errors, validateDates(checkIn, checkOut));
  if (!errors.checkIn && !errors.checkOut) {
    if (checkIn < today) errors.checkIn = "วันเช็คอินต้องเป็นวันนี้หรือหลังจากนี้";
    else if (checkIn > addDays(today, MAX_PUBLIC_DAYS_AHEAD)) errors.checkIn = `จองผ่านเว็บล่วงหน้าได้ไม่เกิน ${MAX_PUBLIC_DAYS_AHEAD} วัน`;
    else if (diffDays(checkIn, checkOut) > MAX_PUBLIC_NIGHTS) {
      errors.checkOut = `จองผ่านเว็บได้สูงสุด ${MAX_PUBLIC_NIGHTS} คืน หากพักนานกว่านี้กรุณาโทรหาโรงแรม`;
    }
  }

  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value: { roomType, guestName, contact, guests, checkIn, checkOut, note } };
}

// ---------- OTA iCalendar (RFC 5545) helpers for Agoda / Booking.com ----------

function icalEscape(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
}

function isoToICalDate(iso: string): string {
  return iso.replace(/-/g, "");
}

function parseICalDateValue(raw: string): string | null {
  const m = raw.trim().match(/^(\d{4})(\d{2})(\d{2})/);
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}`;
  return isValidISODate(iso) ? iso : null;
}

/** Stable, non-sequential UID so a public feed does not reveal booking ids or volume (FNV-1a, not a secret). */
function icalUidHash(bookingId: number, roomId: number): string {
  let h = 0x811c9dc5;
  for (const ch of `${roomId}:${bookingId}:mini-pms`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `b${h.toString(16).padStart(8, "0")}`;
}

/**
 * RFC 5545 feed for one room. `redact: true` (the public feed OTAs pull) writes "Not available" and a hashed UID,
 * so the feed never carries a guest's name, contact or booking channel.
 */
export function generateRoomICal(
  room: Pick<Room, "id" | "number" | "type">,
  bookings: Booking[],
  now = new Date(),
  opts: { redact?: boolean } = {},
): string {
  const stamp = now.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Mini PMS//Hotel Channel Sync//TH",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:Room ${icalEscape(room.number)} (${icalEscape(room.type)})`,
  ];
  for (const b of bookings) {
    if (!blocksRoom(b)) continue;
    lines.push(
      "BEGIN:VEVENT",
      `UID:${opts.redact ? icalUidHash(b.id, room.id) : `mini-pms-booking-${b.id}`}@minipms.local`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${isoToICalDate(b.checkIn)}`,
      `DTEND;VALUE=DATE:${isoToICalDate(b.checkOut)}`,
      `SUMMARY:${opts.redact ? "Not available" : icalEscape(`Booked - ${b.guestName} (${b.source})`)}`,
      "STATUS:CONFIRMED",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

export interface ParsedICalEvent {
  uid: string;
  summary: string;
  checkIn: string;
  checkOut: string;
}

export function parseICalEvents(text: string): ParsedICalEvent[] {
  // Unfold RFC 5545 folded lines (CRLF + space/tab)
  const unfolded = text.replace(/\r?\n[ \t]/g, "");
  const lines = unfolded.split(/\r?\n/);
  const events: ParsedICalEvent[] = [];
  let cur: { uid: string; summary: string; checkIn: string; checkOut: string } | null = null;
  for (const line of lines) {
    const t = line.trim();
    if (t === "BEGIN:VEVENT") {
      cur = { uid: "", summary: "", checkIn: "", checkOut: "" };
      continue;
    }
    if (t === "END:VEVENT") {
      if (cur && cur.checkIn && cur.checkOut) {
        events.push({
          uid: cur.uid,
          summary: cur.summary || "OTA Reservation",
          checkIn: cur.checkIn,
          checkOut: cur.checkOut,
        });
      }
      cur = null;
      continue;
    }
    if (!cur) continue;
    const colon = t.indexOf(":");
    if (colon < 0) continue;
    const prop = t.slice(0, colon).split(";")[0].toUpperCase();
    const val = t.slice(colon + 1).trim();
    if (prop === "UID") cur.uid = val;
    else if (prop === "SUMMARY") cur.summary = val.replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\n/g, " ").replace(/\\\\/g, "\\");
    else if (prop === "DTSTART") cur.checkIn = parseICalDateValue(val) ?? "";
    else if (prop === "DTEND") cur.checkOut = parseICalDateValue(val) ?? "";
  }
  return events;
}

// ---------- status workflow ----------

const NEXT: Record<BookingStatus, BookingStatus[]> = {
  confirmed: ["checked_in", "cancelled"],
  checked_in: ["checked_out"],
  checked_out: [],
  cancelled: [],
};

export function isBookingStatus(s: unknown): s is BookingStatus {
  // Own keys only: `in` would also accept inherited names such as "toString".
  return typeof s === "string" && Object.hasOwn(NEXT, s);
}

/** Returns an error message, or null if the change is allowed. */
export function checkTransition(b: Pick<Booking, "status" | "checkIn" | "checkOut">, to: BookingStatus, today: string): string | null {
  if (!NEXT[b.status].includes(to)) {
    return `เปลี่ยนสถานะจาก "${STATUS_LABEL[b.status]}" เป็น "${STATUS_LABEL[to]}" ไม่ได้`;
  }
  if (to === "checked_in" && today < b.checkIn) return `ยังไม่ถึงวันเช็คอิน (${formatThaiDate(b.checkIn)})`;
  if (to === "checked_in" && today >= b.checkOut) return "เลยวันเช็คเอาท์ของการจองนี้แล้ว ให้ยกเลิกหรือแก้วันที่ก่อน";
  return null;
}

// ---------- monthly report ----------

export interface MonthlyReport {
  month: string;
  daysInMonth: number;
  roomCount: number;
  availableRoomNights: number;
  soldRoomNights: number;
  occupancy: number;
  revenue: number;
  adr: number;
  realizedRoomNights: number;
  realizedRevenue: number;
  upcomingRoomNights: number;
  upcomingRevenue: number;
  bySource: { source: string; roomNights: number; revenue: number; bookings: number }[];
  byRoomType: {
    type: string;
    roomCount: number;
    availableRoomNights: number;
    soldRoomNights: number;
    occupancy: number;
    revenue: number;
    adr: number;
    bookings: number;
  }[];
  turnaround?: {
    avgMinutes: number | null;
    completedCount: number;
  };
}

export function monthlyReport(month: string, roomCount: number, bookings: Booking[], rooms?: Room[]): MonthlyReport {
  const start = `${month}-01`;
  const [y, m] = month.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  const daysInMonth = diffDays(start, next);
  const effectiveRoomCount = rooms ? rooms.length : roomCount;
  const available = effectiveRoomCount * daysInMonth;
  let sold = 0;
  let revenue = 0;
  let realizedRoomNights = 0;
  let realizedRevenue = 0;
  let upcomingRoomNights = 0;
  let upcomingRevenue = 0;
  const src = new Map<string, { roomNights: number; revenue: number; bookings: number }>();

  const roomTypeById = new Map<number, string>();
  const typeAgg = new Map<string, { roomCount: number; soldRoomNights: number; revenue: number; bookings: number }>();
  if (rooms) {
    for (const r of rooms) {
      roomTypeById.set(r.id, r.type);
      const cur = typeAgg.get(r.type) ?? { roomCount: 0, soldRoomNights: 0, revenue: 0, bookings: 0 };
      cur.roomCount += 1;
      typeAgg.set(r.type, cur);
    }
  }

  for (const b of bookings) {
    if (!blocksRoom(b)) continue;
    const n = diffDays(b.checkIn > start ? b.checkIn : start, b.checkOut < next ? b.checkOut : next);
    if (n <= 0) continue;
    const rev = n * b.rate;
    sold += n;
    revenue += rev;
    if (b.status === "checked_in" || b.status === "checked_out") {
      realizedRoomNights += n;
      realizedRevenue += rev;
    } else {
      upcomingRoomNights += n;
      upcomingRevenue += rev;
    }
    const s = src.get(b.source) ?? { roomNights: 0, revenue: 0, bookings: 0 };
    s.roomNights += n;
    s.revenue += rev;
    s.bookings += 1;
    src.set(b.source, s);

    if (rooms) {
      const rType = roomTypeById.get(b.roomId) ?? "อื่น ๆ";
      const t = typeAgg.get(rType) ?? { roomCount: 0, soldRoomNights: 0, revenue: 0, bookings: 0 };
      t.soldRoomNights += n;
      t.revenue += rev;
      t.bookings += 1;
      typeAgg.set(rType, t);
    }
  }

  const byRoomType = [...typeAgg.entries()]
    .map(([type, v]) => {
      const avail = v.roomCount * daysInMonth;
      return {
        type,
        roomCount: v.roomCount,
        availableRoomNights: avail,
        soldRoomNights: v.soldRoomNights,
        occupancy: avail ? v.soldRoomNights / avail : 0,
        revenue: v.revenue,
        adr: v.soldRoomNights ? v.revenue / v.soldRoomNights : 0,
        bookings: v.bookings,
      };
    })
    .sort((a, b) => b.revenue - a.revenue || a.type.localeCompare(b.type));

  return {
    month,
    daysInMonth,
    roomCount: effectiveRoomCount,
    availableRoomNights: available,
    soldRoomNights: sold,
    occupancy: available ? sold / available : 0,
    revenue,
    adr: sold ? revenue / sold : 0,
    realizedRoomNights,
    realizedRevenue,
    upcomingRoomNights,
    upcomingRevenue,
    bySource: [...src.entries()].map(([source, v]) => ({ source, ...v })).sort((a, b) => b.revenue - a.revenue),
    byRoomType,
  };
}

// ---------- CSV export & legacy import helpers ----------

function escapeCsvCell(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return "";
  let s = String(raw);
  // Neutralize Excel formula injection on untrusted text cells
  if (typeof raw === "string" && /^[=+@\t\r]/.test(s)) {
    s = "'" + s;
  } else if (typeof raw === "string" && s.startsWith("-") && !/^-\d+(\.\d+)?$/.test(s)) {
    s = "'" + s;
  }
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/** Builds a UTF-8 BOM CSV string so Microsoft Excel opens Thai text cleanly. */
export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const lines = [headers.map(escapeCsvCell).join(","), ...rows.map((r) => r.map(escapeCsvCell).join(","))];
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

/** Parses RFC 4180 CSV text (supporting quoted fields, embedded newlines, and UTF-8 BOM). */
export function parseCsvMatrix(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
      continue;
    }
    if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(field.trim());
      field = "";
    } else if (c === "\r") {
      if (src[i + 1] === "\n") i++;
      row.push(field.trim());
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = [];
      field = "";
    } else if (c === "\n") {
      row.push(field.trim());
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = [];
      field = "";
    } else {
      field += c;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell !== "")) rows.push(row);
  return rows;
}

export function parseCsvRows(text: string): Record<string, string>[] {
  const matrix = parseCsvMatrix(text);
  if (matrix.length < 2) return [];
  const headers = matrix[0].map((h) => h.trim().toLowerCase());
  return matrix.slice(1).map((cells) => {
    const obj: Record<string, string> = {};
    for (let i = 0; i < headers.length; i++) {
      if (headers[i]) obj[headers[i]] = cells[i] ?? "";
    }
    return obj;
  });
}

const TH_MONTH_MAP: Record<string, number> = {
  "ม.ค.": 1, "ม.ค": 1, "มกราคม": 1,
  "ก.พ.": 2, "ก.พ": 2, "กุมภาพันธ์": 2,
  "มี.ค.": 3, "มี.ค": 3, "มีนาคม": 3,
  "เม.ย.": 4, "เม.ย": 4, "เมษายน": 4,
  "พ.ค.": 5, "พ.ค": 5, "พฤษภาคม": 5,
  "มิ.ย.": 6, "มิ.ย": 6, "มิถุนายน": 6,
  "ก.ค.": 7, "ก.ค": 7, "กรกฎาคม": 7,
  "ส.ค.": 8, "ส.ค": 8, "สิงหาคม": 8,
  "ก.ย.": 9, "ก.ย": 9, "กันยายน": 9,
  "ต.ค.": 10, "ต.ค": 10, "ตุลาคม": 10,
  "พ.ย.": 11, "พ.ย": 11, "พฤศจิกายน": 11,
  "ธ.ค.": 12, "ธ.ค": 12, "ธันวาคม": 12,
};

function normalizeYear(y: number): number {
  if (y >= 2400) return y - 543; // พ.ศ. เช่น 2569 → 2026
  if (y >= 0 && y < 100) return y >= 50 ? 2500 + y - 543 : 2000 + y; // พ.ศ. 2 หลัก (69 → 2569 → 2026) หรือ ค.ศ. 2 หลัก (26 → 2026)
  return y;
}

/** Converts an Excel 1900 date serial number (e.g. 46380) to ISO YYYY-MM-DD. */
export function parseExcelSerialDate(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 20000 || serial > 100000) return null;
  const ms = Date.UTC(1899, 11, 30) + Math.floor(serial) * 86_400_000;
  const iso = new Date(ms).toISOString().slice(0, 10);
  return isValidISODate(iso) ? iso : null;
}

/**
 * Accepts Date objects, Excel serial numbers, ISO YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY,
 * Thai Buddhist Era (24/12/2569 or 24/12/69), and Thai month text ("24 ธ.ค. 2569").
 */
export function parseFlexibleDate(raw: unknown): string | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = normalizeYear(raw.getUTCFullYear());
    const iso = `${String(y).padStart(4, "0")}-${String(raw.getUTCMonth() + 1).padStart(2, "0")}-${String(raw.getUTCDate()).padStart(2, "0")}`;
    return isValidISODate(iso) ? iso : null;
  }
  if (typeof raw === "number") {
    return parseExcelSerialDate(raw);
  }
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s) return null;

  if (/^\d{5}(\.\d+)?$/.test(s)) {
    return parseExcelSerialDate(Number(s));
  }

  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (iso) {
    const y = normalizeYear(Number(iso[1]));
    const candidate = `${String(y).padStart(4, "0")}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
    return isValidISODate(candidate) ? candidate : null;
  }

  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})(?:\s.*)?$/);
  if (dmy) {
    const y = normalizeYear(Number(dmy[3]));
    const candidate = `${String(y).padStart(4, "0")}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
    return isValidISODate(candidate) ? candidate : null;
  }

  const thaiText = s.match(/^(\d{1,2})\s+([^\s\d]+)\s+(\d{2,4})$/);
  if (thaiText) {
    const m = TH_MONTH_MAP[thaiText[2]];
    if (m) {
      const y = normalizeYear(Number(thaiText[3]));
      const candidate = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${thaiText[1].padStart(2, "0")}`;
      return isValidISODate(candidate) ? candidate : null;
    }
  }

  return null;
}

const IMPORT_SOURCE_ALIASES: Record<string, string> = {
  "walk-in": "walk-in",
  walkin: "walk-in",
  "หน้าเคาน์เตอร์": "walk-in",
  "วอล์คอิน": "walk-in",
  phone: "phone",
  tel: "phone",
  "โทรศัพท์": "phone",
  "โทร": "phone",
  line: "line",
  "ไลน์": "line",
  email: "email",
  "อีเมล": "email",
  "direct-web": "direct-web",
  direct: "direct-web",
  website: "direct-web",
  web: "direct-web",
  "เว็บโรงแรม": "direct-web",
  "เว็บไซต์โรงแรม": "direct-web",
  agoda: "agoda",
  "booking.com": "booking.com",
  booking: "booking.com",
  other: "other",
  "อื่น ๆ": "other",
  "ช่องทางอื่น": "other",
};

export interface RawImportRow {
  line: number;
  roomNumber: string;
  guestName: string;
  contact: string;
  guests: string;
  checkIn: unknown;
  checkOut: unknown;
  rate: string;
  source: string;
  note: string;
}

function pickImportField(row: Record<string, unknown>, keys: string[]): unknown {
  for (const k of keys) {
    const val = row[k];
    if (val !== undefined && val !== null && String(val).trim() !== "") return val;
  }
  return "";
}

/** Normalizes flexible Thai/English Excel or CSV column headers into a standard import row. */
export function normalizeImportRow(row: Record<string, unknown>, line: number): RawImportRow {
  const lowered: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    lowered[k.trim().toLowerCase()] = v;
  }
  const str = (v: unknown) => (v == null ? "" : String(v).trim());
  const rawSource = str(pickImportField(lowered, ["source", "channel", "ช่องทาง", "ช่องทางการจอง"])).toLowerCase();
  const rawRate = str(pickImportField(lowered, ["rate", "price", "ราคา", "ราคาต่อคืน", "ราคา/คืน"])).replace(/[,฿\s]/g, "");

  return {
    line,
    roomNumber: str(pickImportField(lowered, ["room", "room_number", "room_no", "roomnumber", "ห้อง", "เลขห้อง", "หมายเลขห้อง"])),
    guestName: str(pickImportField(lowered, ["guest_name", "guest", "guestname", "name", "ชื่อแขก", "ชื่อผู้เข้าพัก", "ชื่อ-นามสกุล", "ชื่อ"])),
    contact: str(pickImportField(lowered, ["contact", "phone", "tel", "mobile", "email", "เบอร์โทร", "เบอร์ติดต่อ", "ติดต่อ", "เบอร์โทร/อีเมล"])),
    guests: str(pickImportField(lowered, ["guests", "pax", "จำนวนคน", "ผู้เข้าพัก", "จำนวนผู้เข้าพัก"])),
    checkIn: pickImportField(lowered, ["check_in", "checkin", "check-in", "เช็คอิน", "วันเช็คอิน", "วันเข้า", "เข้าพัก"]),
    checkOut: pickImportField(lowered, ["check_out", "checkout", "check-out", "เช็คเอาท์", "วันเช็คเอาท์", "วันออก", "ออก"]),
    rate: rawRate,
    source: IMPORT_SOURCE_ALIASES[rawSource] ?? (rawSource || "other"),
    note: str(pickImportField(lowered, ["note", "notes", "remark", "remarks", "หมายเหตุ"])),
  };
}

// ---------- formatting ----------

export function formatTHB(n: number): string {
  return new Intl.NumberFormat("th-TH", { maximumFractionDigits: 0 }).format(n) + " ฿";
}

const TH_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const TH_MONTHS_LONG = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const TH_DAYS = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];

export function formatThaiDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${TH_MONTHS[m - 1]} ${y + 543}`;
}

export function formatThaiMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${TH_MONTHS_LONG[m - 1]} ${y + 543}`;
}

export function formatThaiDateTime(iso?: string | null, dateStyle: "short" | "medium" | "long" = "medium"): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", dateStyle, timeStyle: "short" }).format(new Date(iso));
}

export function formatThaiDateOnly(iso?: string | null): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium" }).format(new Date(iso));
}

export function timeAgoThai(iso: string, nowMs = Date.now()): string {
  const mins = Math.round((nowMs - Date.parse(iso)) / 60000);
  if (mins < 1) return "เมื่อสักครู่";
  if (mins < 60) return `${mins} นาทีที่แล้ว`;
  const h = Math.floor(mins / 60);
  return h < 24 ? `${h} ชม. ที่แล้ว` : `${Math.floor(h / 24)} วันที่แล้ว`;
}

export function shortThaiDay(iso: string): { dow: string; day: number; month: string } {
  const d = new Date(iso + "T00:00:00Z");
  return { dow: TH_DAYS[d.getUTCDay()], day: d.getUTCDate(), month: TH_MONTHS[d.getUTCMonth()] };
}

const TH_DIGITS = ["ศูนย์", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"];
const TH_POS = ["", "สิบ", "ร้อย", "พัน", "หมื่น", "แสน"];

function readUnderMillion(n: number): string {
  const digits = String(n).split("").map(Number);
  const len = digits.length;
  let out = "";
  for (let i = 0; i < len; i++) {
    const d = digits[i];
    const pos = len - 1 - i;
    if (d === 0) continue;
    if (pos === 0 && d === 1 && len > 1) out += "เอ็ด";
    else if (pos === 1 && d === 2) out += "ยี่สิบ";
    else if (pos === 1 && d === 1) out += "สิบ";
    else out += TH_DIGITS[d] + TH_POS[pos];
  }
  return out;
}

/** Converts a non-negative integer THB amount into formal Thai receipt text (e.g. 5400 → "ห้าพันสี่ร้อยบาทถ้วน"). */
export function thaiBahtText(amount: number): string {
  const n = Math.max(0, Math.round(amount));
  if (n === 0) return "ศูนย์บาทถ้วน";
  const millions = Math.floor(n / 1_000_000);
  const rest = n % 1_000_000;
  let words = "";
  if (millions > 0) words += `${readUnderMillion(millions)}ล้าน`;
  if (rest > 0) words += readUnderMillion(rest);
  return `${words}บาทถ้วน`;
}


// ---------- import commit: untrusted rows from the browser ----------

const importText = (v: unknown) =>
  typeof v === "string" ? v.trim() : typeof v === "number" && Number.isFinite(v) ? String(v) : "";

export type NormalizedImportRow =
  | { ok: false; line: number; reason: string }
  | {
      ok: true;
      line: number;
      roomId?: number;
      roomNumber: string;
      guestName: string;
      contact: string;
      guests: unknown;
      checkIn: unknown;
      checkOut: unknown;
      rate: unknown;
      source: string;
      note: string;
    };

/** Turns one row of POST /api/import/commit into known types; never throws, whatever the client sent. */
export function normalizeCommitRow(raw: unknown, index: number): NormalizedImportRow {
  const fallbackLine = index + 2; // + header row, 1-based
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, line: fallbackLine, reason: "รูปแบบแถวไม่ถูกต้อง" };
  }
  const r = raw as Record<string, unknown>;
  const line = typeof r.line === "number" && Number.isInteger(r.line) && r.line > 0 ? r.line : fallbackLine;
  const roomIdNum = Number(r.roomId);
  return {
    ok: true,
    line,
    roomId: r.roomId != null && r.roomId !== "" && Number.isInteger(roomIdNum) && roomIdNum > 0 ? roomIdNum : undefined,
    roomNumber: importText(r.roomNumber),
    guestName: importText(r.guestName),
    contact: importText(r.contact),
    guests: r.guests,
    checkIn: r.checkIn,
    checkOut: r.checkOut,
    rate: r.rate,
    source: importText(r.source),
    note: importText(r.note),
  };
}
