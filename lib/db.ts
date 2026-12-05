import fs from "node:fs";
import path from "node:path";
import { Pool, type PoolClient, type QueryResult } from "pg";
import { DEFAULT_STAFF_ACCOUNTS, hashPassword, randomToken } from "./auth-crypto.ts";
import { ROOM_TYPES } from "./logic.ts";

/**
 * Dual SQL database adapter:
 * - Default (no DATABASE_URL): SQLite via Node's built-in `node:sqlite` (zero-config, single file data/pms.db).
 * - Production (DATABASE_URL=postgres://...): PostgreSQL via `pg` connection pool + row-level FOR UPDATE locks
 *   + PL/pgSQL BOOKING_OVERLAP trigger.
 */

export type DbDialect = "sqlite" | "postgres";
export type Row = Record<string, unknown>;

export interface DbClient {
  readonly dialect: DbDialect;
  query<T extends Row = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  queryOne<T extends Row = Row>(sql: string, params?: unknown[]): Promise<T | undefined>;
  execute(sql: string, params?: unknown[]): Promise<{ changes: number }>;
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

interface SqliteStatement {
  run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  get(...params: unknown[]): Record<string, unknown> | undefined;
  all(...params: unknown[]): Record<string, unknown>[];
}

interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

export interface PgQueryable {
  query(text: string, values?: unknown[]): Promise<Pick<QueryResult, "rows" | "rowCount">>;
}

export interface PgPoolLike extends PgQueryable {
  connect(): Promise<PgQueryable & { release(): void }>;
  end(): Promise<void>;
}

export function detectDialect(env: Record<string, string | undefined> = process.env): DbDialect {
  const url = env.DATABASE_URL?.trim() ?? "";
  if (/^postgres(ql)?:\/\//i.test(url)) return "postgres";
  return "sqlite";
}

/**
 * Converts SQLite-style `?` placeholders into PostgreSQL `$1, $2, ...` placeholders
 * while leaving `?` inside single-quoted string literals and `--` comments untouched.
 */
export function toPgParams(sql: string): string {
  let out = "";
  let idx = 1;
  let inSingle = false;
  let inLineComment = false;
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    if (inLineComment) {
      out += c;
      if (c === "\n") inLineComment = false;
      continue;
    }
    if (inSingle) {
      out += c;
      if (c === "'") {
        if (sql[i + 1] === "'") {
          out += "'";
          i++;
        } else {
          inSingle = false;
        }
      }
      continue;
    }
    if (c === "-" && sql[i + 1] === "-") {
      inLineComment = true;
      out += "--";
      i++;
      continue;
    }
    if (c === "'") {
      inSingle = true;
      out += c;
      continue;
    }
    if (c === "?") {
      out += `$${idx++}`;
    } else {
      out += c;
    }
  }
  return out;
}

export const SCHEMA_SQLITE = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS rooms (
  id                INTEGER PRIMARY KEY,
  number            TEXT    NOT NULL UNIQUE,
  type              TEXT    NOT NULL,
  rate              INTEGER NOT NULL CHECK (rate >= 0),
  status            TEXT    NOT NULL DEFAULT 'clean' CHECK (status IN ('clean','dirty','out_of_order')),
  status_updated_at TEXT    NOT NULL,
  ical_token        TEXT    NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS bookings (
  id             INTEGER PRIMARY KEY,
  room_id        INTEGER NOT NULL REFERENCES rooms(id),
  guest_name     TEXT    NOT NULL CHECK (length(trim(guest_name)) > 0),
  contact        TEXT    NOT NULL DEFAULT '',
  guests         INTEGER NOT NULL DEFAULT 1 CHECK (guests BETWEEN 1 AND 10),
  check_in       TEXT    NOT NULL,
  check_out      TEXT    NOT NULL,
  rate           INTEGER NOT NULL CHECK (rate >= 0),
  source         TEXT    NOT NULL DEFAULT 'walk-in',
  note           TEXT    NOT NULL DEFAULT '',
  status         TEXT    NOT NULL DEFAULT 'confirmed'
                 CHECK (status IN ('confirmed','checked_in','checked_out','cancelled')),
  created_at     TEXT    NOT NULL,
  checked_in_at  TEXT,
  checked_out_at TEXT,
  external_ref   TEXT    NOT NULL DEFAULT '',
  verified_at    TEXT,
  CHECK (check_out > check_in)
);

CREATE TABLE IF NOT EXISTS receipts (
  id              INTEGER PRIMARY KEY,
  receipt_no      TEXT    NOT NULL UNIQUE,
  booking_id      INTEGER NOT NULL REFERENCES bookings(id),
  payer_name      TEXT    NOT NULL CHECK (length(trim(payer_name)) > 0),
  tax_id          TEXT    NOT NULL DEFAULT '',
  payment_method  TEXT    NOT NULL CHECK (payment_method IN ('cash','transfer','promptpay','card')),
  include_vat     INTEGER NOT NULL DEFAULT 0 CHECK (include_vat IN (0, 1)),
  nights          INTEGER NOT NULL CHECK (nights >= 1),
  rate            INTEGER NOT NULL CHECK (rate >= 0),
  subtotal        INTEGER NOT NULL CHECK (subtotal >= 0),
  vat_amount      INTEGER NOT NULL CHECK (vat_amount >= 0),
  grand_total     INTEGER NOT NULL CHECK (grand_total >= 0),
  issued_at       TEXT    NOT NULL,
  guest_name      TEXT    NOT NULL DEFAULT '',
  check_in        TEXT    NOT NULL DEFAULT '',
  check_out       TEXT    NOT NULL DEFAULT '',
  room_number     TEXT    NOT NULL DEFAULT '',
  room_type       TEXT    NOT NULL DEFAULT '',
  voided_at       TEXT,
  voided_by       TEXT    NOT NULL DEFAULT '',
  void_reason     TEXT    NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS channel_sync_logs (
  id           INTEGER PRIMARY KEY,
  channel      TEXT    NOT NULL CHECK (channel IN ('agoda','booking.com')),
  room_id      INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  external_ref TEXT    NOT NULL DEFAULT '',
  guest_name   TEXT    NOT NULL,
  check_in     TEXT    NOT NULL,
  check_out    TEXT    NOT NULL,
  result       TEXT    NOT NULL CHECK (result IN ('imported','duplicate','conflict','error')),
  message      TEXT    NOT NULL,
  synced_at    TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  username      TEXT    NOT NULL UNIQUE,
  display_name  TEXT    NOT NULL,
  role          TEXT    NOT NULL CHECK (role IN ('manager','reception','housekeeping')),
  password_hash TEXT    NOT NULL,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  session_version INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS housekeeping_logs (
  id               INTEGER PRIMARY KEY,
  room_id          INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  booking_id       INTEGER,
  dirty_at         TEXT    NOT NULL,
  cleaned_at       TEXT,
  duration_minutes INTEGER,
  cleaned_by       TEXT    NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id             INTEGER PRIMARY KEY,
  actor_username TEXT    NOT NULL,
  actor_name     TEXT    NOT NULL,
  actor_role     TEXT    NOT NULL,
  action         TEXT    NOT NULL,
  entity_type    TEXT    NOT NULL CHECK (entity_type IN ('booking','room','receipt','channel','auth')),
  entity_id      INTEGER,
  summary        TEXT    NOT NULL,
  created_at     TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bookings_room_dates ON bookings (room_id, check_in, check_out);
CREATE INDEX IF NOT EXISTS idx_hk_logs_room ON housekeeping_logs (room_id, cleaned_at);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs (created_at);

-- Last line of defence: even a buggy endpoint or a manual SQL insert cannot double-book.
-- Stays are half-open [check_in, check_out), so check-out day = next guest's check-in day is fine.
CREATE TRIGGER IF NOT EXISTS bookings_no_overlap_insert
BEFORE INSERT ON bookings
WHEN NEW.status <> 'cancelled' AND EXISTS (
  SELECT 1 FROM bookings b
  WHERE b.room_id = NEW.room_id AND b.status <> 'cancelled'
    AND b.check_in < NEW.check_out AND NEW.check_in < b.check_out)
BEGIN
  SELECT RAISE(ABORT, 'BOOKING_OVERLAP');
END;

CREATE TRIGGER IF NOT EXISTS bookings_no_overlap_update
BEFORE UPDATE OF room_id, check_in, check_out, status ON bookings
WHEN NEW.status <> 'cancelled' AND EXISTS (
  SELECT 1 FROM bookings b
  WHERE b.id <> NEW.id AND b.room_id = NEW.room_id AND b.status <> 'cancelled'
    AND b.check_in < NEW.check_out AND NEW.check_in < b.check_out)
BEGIN
  SELECT RAISE(ABORT, 'BOOKING_OVERLAP');
END;
`;

/**
 * A receipt keeps its own copy of guest, dates and room as they were when it was issued, so editing the booking
 * later never changes a printed accounting document. Older receipts are filled once from their booking.
 */
const RECEIPT_SNAPSHOT_MIGRATION_PG = `
ALTER TABLE receipts ADD COLUMN IF NOT EXISTS guest_name TEXT NOT NULL DEFAULT '';
ALTER TABLE receipts ADD COLUMN IF NOT EXISTS check_in TEXT NOT NULL DEFAULT '';
ALTER TABLE receipts ADD COLUMN IF NOT EXISTS check_out TEXT NOT NULL DEFAULT '';
ALTER TABLE receipts ADD COLUMN IF NOT EXISTS room_number TEXT NOT NULL DEFAULT '';
ALTER TABLE receipts ADD COLUMN IF NOT EXISTS room_type TEXT NOT NULL DEFAULT '';
UPDATE receipts rc SET guest_name = b.guest_name, check_in = b.check_in, check_out = b.check_out,
       room_number = r.number, room_type = r.type
  FROM bookings b JOIN rooms r ON r.id = b.room_id
 WHERE b.id = rc.booking_id AND rc.room_number = '';
-- Voided receipts: several per booking allowed, but only one that is not voided
ALTER TABLE receipts ADD COLUMN IF NOT EXISTS voided_at TEXT;
ALTER TABLE receipts ADD COLUMN IF NOT EXISTS voided_by TEXT NOT NULL DEFAULT '';
ALTER TABLE receipts ADD COLUMN IF NOT EXISTS void_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE receipts DROP CONSTRAINT IF EXISTS receipts_booking_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS idx_receipts_active_booking ON receipts (booking_id) WHERE voided_at IS NULL;`;

export const SCHEMA_POSTGRES = `
CREATE TABLE IF NOT EXISTS rooms (
  id                INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  number            TEXT    NOT NULL UNIQUE,
  type              TEXT    NOT NULL,
  rate              INTEGER NOT NULL CHECK (rate >= 0),
  status            TEXT    NOT NULL DEFAULT 'clean' CHECK (status IN ('clean','dirty','out_of_order')),
  status_updated_at TEXT    NOT NULL,
  ical_token        TEXT    NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS bookings (
  id             INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  room_id        INTEGER NOT NULL REFERENCES rooms(id),
  guest_name     TEXT    NOT NULL CHECK (length(trim(guest_name)) > 0),
  contact        TEXT    NOT NULL DEFAULT '',
  guests         INTEGER NOT NULL DEFAULT 1 CHECK (guests BETWEEN 1 AND 10),
  check_in       TEXT    NOT NULL,
  check_out      TEXT    NOT NULL,
  rate           INTEGER NOT NULL CHECK (rate >= 0),
  source         TEXT    NOT NULL DEFAULT 'walk-in',
  note           TEXT    NOT NULL DEFAULT '',
  status         TEXT    NOT NULL DEFAULT 'confirmed'
                 CHECK (status IN ('confirmed','checked_in','checked_out','cancelled')),
  created_at     TEXT    NOT NULL,
  checked_in_at  TEXT,
  checked_out_at TEXT,
  external_ref   TEXT    NOT NULL DEFAULT '',
  verified_at    TEXT,
  CHECK (check_out > check_in)
);

CREATE INDEX IF NOT EXISTS idx_bookings_room_dates ON bookings (room_id, check_in, check_out);

CREATE OR REPLACE FUNCTION prevent_booking_overlap()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status <> 'cancelled' THEN
    IF EXISTS (
      SELECT 1 FROM bookings b
      WHERE b.room_id = NEW.room_id
        AND b.status <> 'cancelled'
        AND (TG_OP = 'INSERT' OR b.id <> NEW.id)
        AND b.check_in < NEW.check_out
        AND NEW.check_in < b.check_out
    ) THEN
      RAISE EXCEPTION 'BOOKING_OVERLAP';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS bookings_no_overlap_trigger ON bookings;
CREATE TRIGGER bookings_no_overlap_trigger
BEFORE INSERT OR UPDATE OF room_id, check_in, check_out, status ON bookings
FOR EACH ROW
EXECUTE FUNCTION prevent_booking_overlap();

CREATE TABLE IF NOT EXISTS receipts (
  id              INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  receipt_no      TEXT    NOT NULL UNIQUE,
  booking_id      INTEGER NOT NULL REFERENCES bookings(id),
  payer_name      TEXT    NOT NULL CHECK (length(trim(payer_name)) > 0),
  tax_id          TEXT    NOT NULL DEFAULT '',
  payment_method  TEXT    NOT NULL CHECK (payment_method IN ('cash','transfer','promptpay','card')),
  include_vat     INTEGER NOT NULL DEFAULT 0 CHECK (include_vat IN (0, 1)),
  nights          INTEGER NOT NULL CHECK (nights >= 1),
  rate            INTEGER NOT NULL CHECK (rate >= 0),
  subtotal        INTEGER NOT NULL CHECK (subtotal >= 0),
  vat_amount      INTEGER NOT NULL CHECK (vat_amount >= 0),
  grand_total     INTEGER NOT NULL CHECK (grand_total >= 0),
  issued_at       TEXT    NOT NULL,
  guest_name      TEXT    NOT NULL DEFAULT '',
  check_in        TEXT    NOT NULL DEFAULT '',
  check_out       TEXT    NOT NULL DEFAULT '',
  room_number     TEXT    NOT NULL DEFAULT '',
  room_type       TEXT    NOT NULL DEFAULT '',
  voided_at       TEXT,
  voided_by       TEXT    NOT NULL DEFAULT '',
  void_reason     TEXT    NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS channel_sync_logs (
  id           INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  channel      TEXT    NOT NULL CHECK (channel IN ('agoda','booking.com')),
  room_id      INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  external_ref TEXT    NOT NULL DEFAULT '',
  guest_name   TEXT    NOT NULL,
  check_in     TEXT    NOT NULL,
  check_out    TEXT    NOT NULL,
  result       TEXT    NOT NULL CHECK (result IN ('imported','duplicate','conflict','error')),
  message      TEXT    NOT NULL,
  synced_at    TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  username      TEXT    NOT NULL UNIQUE,
  display_name  TEXT    NOT NULL,
  role          TEXT    NOT NULL CHECK (role IN ('manager','reception','housekeeping')),
  password_hash TEXT    NOT NULL,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  session_version INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS housekeeping_logs (
  id               INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  room_id          INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  booking_id       INTEGER,
  dirty_at         TEXT    NOT NULL,
  cleaned_at       TEXT,
  duration_minutes INTEGER,
  cleaned_by       TEXT    NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id             INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  actor_username TEXT    NOT NULL,
  actor_name     TEXT    NOT NULL,
  actor_role     TEXT    NOT NULL,
  action         TEXT    NOT NULL,
  entity_type    TEXT    NOT NULL CHECK (entity_type IN ('booking','room','receipt','channel','auth')),
  entity_id      INTEGER,
  summary        TEXT    NOT NULL,
  created_at     TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_hk_logs_room ON housekeeping_logs (room_id, cleaned_at);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs (created_at);
-- Migrations (idempotent) for databases created before these columns existed
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;
${RECEIPT_SNAPSHOT_MIGRATION_PG}
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS ical_token TEXT NOT NULL DEFAULT '';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'bookings' AND column_name = 'verified_at') THEN
    ALTER TABLE bookings ADD COLUMN verified_at TEXT;
    UPDATE bookings SET verified_at = created_at WHERE source = 'direct-web';
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS idx_rooms_ical_token ON rooms (ical_token) WHERE ical_token <> '';
`;

const SEED_PLAN: readonly [string, number, number][] = [
  ["Standard", 101, 118],
  ["Deluxe", 201, 210],
  ["Suite", 301, 302],
];

let cachedSeedUsers:
  | { username: string; displayName: string; role: string; passwordHash: string; mustChange: number }[]
  | null = null;

/**
 * Initial staff accounts.
 * - dev/test: password "1234" (shown as quick-login buttons on /login), no forced change.
 * - production: PMS_INITIAL_PASSWORD if set, otherwise a random password per account printed once to the
 *   server log. Every account must change its password at first login.
 */
function getSeedUsers() {
  if (!cachedSeedUsers) {
    const production = process.env.NODE_ENV === "production";
    const shared = process.env.PMS_INITIAL_PASSWORD?.trim();
    cachedSeedUsers = DEFAULT_STAFF_ACCOUNTS.map((u) => {
      const password = !production ? u.defaultPassword : shared || randomToken(6);
      if (production && !shared) {
        console.warn(`[mini-pms] บัญชีเริ่มต้น ${u.username} รหัสผ่านชั่วคราว: ${password} (ต้องเปลี่ยนเมื่อเข้าสู่ระบบครั้งแรก)`);
      }
      return {
        username: u.username,
        displayName: u.displayName,
        role: u.role,
        passwordHash: hashPassword(password),
        mustChange: production ? 1 : 0,
      };
    });
  }
  return cachedSeedUsers;
}

/** Rooms from the brief: Standard 101–118, Deluxe 201–210, Suite 301–302 + default staff accounts. */
async function seedInitialDataAsync(db: DbClient) {
  const row = await db.queryOne<{ n: number | string }>("SELECT COUNT(*) AS n FROM rooms");
  if (Number(row?.n ?? 0) === 0) {
    const now = new Date().toISOString();
    await db.transaction(async (tx) => {
      const check = await tx.queryOne<{ n: number | string }>("SELECT COUNT(*) AS n FROM rooms");
      if (Number(check?.n ?? 0) > 0) return;
      for (const [type, from, to] of SEED_PLAN) {
        const rate = ROOM_TYPES.find((t) => t.type === type)!.rate;
        for (let n = from; n <= to; n++) {
          await tx.execute(
            "INSERT INTO rooms (number, type, rate, status, status_updated_at, ical_token) VALUES (?, ?, ?, 'clean', ?, ?)",
            [String(n), type, rate, now, randomToken()],
          );
        }
      }
    });
  }

  const userRow = await db.queryOne<{ n: number | string }>("SELECT COUNT(*) AS n FROM users");
  if (Number(userRow?.n ?? 0) === 0) {
    const now = new Date().toISOString();
    await db.transaction(async (tx) => {
      const check = await tx.queryOne<{ n: number | string }>("SELECT COUNT(*) AS n FROM users");
      if (Number(check?.n ?? 0) > 0) return;
      for (const u of getSeedUsers()) {
        await tx.execute(
          "INSERT INTO users (username, display_name, role, password_hash, must_change_password, created_at) VALUES (?, ?, ?, ?, ?, ?)",
          [u.username, u.displayName, u.role, u.passwordHash, u.mustChange, now],
        );
      }
    });
  }

  // Rooms created before iCal tokens existed (or added without one) get a fresh random token.
  const missing = await db.query<{ id: number }>("SELECT id FROM rooms WHERE ical_token = ''");
  for (const r of missing) {
    await db.execute("UPDATE rooms SET ical_token = ? WHERE id = ? AND ical_token = ''", [randomToken(), Number(r.id)]);
  }
}

function seedInitialDataSync(raw: SqliteDatabase) {
  const count = Number(raw.prepare("SELECT COUNT(*) AS n FROM rooms").get()?.n ?? 0);
  if (count === 0) {
    const now = new Date().toISOString();
    const insert = raw.prepare(
      "INSERT INTO rooms (number, type, rate, status, status_updated_at, ical_token) VALUES (?, ?, ?, 'clean', ?, ?)",
    );
    raw.exec("BEGIN");
    try {
      for (const [type, from, to] of SEED_PLAN) {
        const rate = ROOM_TYPES.find((t) => t.type === type)!.rate;
        for (let n = from; n <= to; n++) insert.run(String(n), type, rate, now, randomToken());
      }
      raw.exec("COMMIT");
    } catch (e) {
      raw.exec("ROLLBACK");
      throw e;
    }
  }

  const userCount = Number(raw.prepare("SELECT COUNT(*) AS n FROM users").get()?.n ?? 0);
  if (userCount === 0) {
    const now = new Date().toISOString();
    const insertUser = raw.prepare(
      "INSERT INTO users (username, display_name, role, password_hash, must_change_password, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    );
    raw.exec("BEGIN");
    try {
      for (const u of getSeedUsers()) {
        insertUser.run(u.username, u.displayName, u.role, u.passwordHash, u.mustChange, now);
      }
      raw.exec("COMMIT");
    } catch (e) {
      raw.exec("ROLLBACK");
      throw e;
    }
  }
}

/**
 * Voiding receipts (refunds / corrections): a booking may have several receipts over time but only ONE that is
 * not voided. Old databases declared `booking_id ... UNIQUE`, which SQLite cannot drop in place, so the table
 * is rebuilt once with the current definition and every row copied across (numbers and ids unchanged).
 */
function migrateReceiptVoidSqlite(raw: SqliteDatabase) {
  const cols = raw.prepare("PRAGMA table_info(receipts)").all();
  if (!cols.some((c) => c.name === "voided_at")) raw.exec("ALTER TABLE receipts ADD COLUMN voided_at TEXT;");
  if (!cols.some((c) => c.name === "voided_by")) raw.exec("ALTER TABLE receipts ADD COLUMN voided_by TEXT NOT NULL DEFAULT '';");
  if (!cols.some((c) => c.name === "void_reason")) raw.exec("ALTER TABLE receipts ADD COLUMN void_reason TEXT NOT NULL DEFAULT '';");

  const tableSql = String(raw.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'receipts'").get()?.sql ?? "");
  if (/booking_id\s+INTEGER\s+NOT\s+NULL\s+UNIQUE/i.test(tableSql)) {
    const body = SCHEMA_SQLITE.match(/CREATE TABLE IF NOT EXISTS receipts \(([\s\S]*?)\n\);/)?.[1];
    if (!body) throw new Error("receipts table definition not found in SCHEMA_SQLITE");
    const names = raw
      .prepare("PRAGMA table_info(receipts)")
      .all()
      .map((c) => `"${String(c.name)}"`)
      .join(", ");
    raw.exec("BEGIN");
    try {
      raw.exec(`CREATE TABLE receipts_new (${body}\n);`);
      raw.exec(`INSERT INTO receipts_new (${names}) SELECT ${names} FROM receipts;`);
      raw.exec("DROP TABLE receipts;");
      raw.exec("ALTER TABLE receipts_new RENAME TO receipts;");
      raw.exec("COMMIT");
    } catch (e) {
      raw.exec("ROLLBACK");
      throw e;
    }
  }
  raw.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_receipts_active_booking ON receipts (booking_id) WHERE voided_at IS NULL;");
}

export function openSqliteDatabase(file: string): DbClient {
  const load = (process as unknown as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule;
  const sqlite = load?.("node:sqlite") as
    | { DatabaseSync: new (file: string) => SqliteDatabase }
    | undefined;
  if (!sqlite) {
    throw new Error(`ต้องใช้ Node.js 22.13 ขึ้นไป (ตอนนี้ ${process.version}) เพราะโหมด SQLite ใช้ node:sqlite ที่มากับ Node`);
  }
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const raw = new sqlite.DatabaseSync(file);
  if (file !== ":memory:") raw.exec("PRAGMA journal_mode = WAL;");
  raw.exec("PRAGMA busy_timeout = 5000;");
  raw.exec(SCHEMA_SQLITE);
  const bookingCols = raw.prepare("PRAGMA table_info(bookings)").all();
  if (!bookingCols.some((c) => c.name === "external_ref")) {
    raw.exec("ALTER TABLE bookings ADD COLUMN external_ref TEXT NOT NULL DEFAULT '';");
  }
  if (!bookingCols.some((c) => c.name === "verified_at")) {
    raw.exec("ALTER TABLE bookings ADD COLUMN verified_at TEXT;");
    // Web bookings made before this feature were handled already; only new ones go on the to-call list.
    raw.exec("UPDATE bookings SET verified_at = created_at WHERE source = 'direct-web';");
  }
  const roomCols = raw.prepare("PRAGMA table_info(rooms)").all();
  if (!roomCols.some((c) => c.name === "ical_token")) {
    raw.exec("ALTER TABLE rooms ADD COLUMN ical_token TEXT NOT NULL DEFAULT '';");
  }
  const userCols = raw.prepare("PRAGMA table_info(users)").all();
  if (!userCols.some((c) => c.name === "must_change_password")) {
    raw.exec("ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;");
  }
  if (!userCols.some((c) => c.name === "session_version")) {
    raw.exec("ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0;");
  }
  const receiptCols = raw.prepare("PRAGMA table_info(receipts)").all();
  for (const col of ["guest_name", "check_in", "check_out", "room_number", "room_type"]) {
    if (!receiptCols.some((c) => c.name === col)) raw.exec(`ALTER TABLE receipts ADD COLUMN ${col} TEXT NOT NULL DEFAULT '';`);
  }
  // Receipts issued before the snapshot columns existed: copy from their booking once.
  raw.exec(`UPDATE receipts SET
      guest_name  = (SELECT b.guest_name FROM bookings b WHERE b.id = receipts.booking_id),
      check_in    = (SELECT b.check_in FROM bookings b WHERE b.id = receipts.booking_id),
      check_out   = (SELECT b.check_out FROM bookings b WHERE b.id = receipts.booking_id),
      room_number = (SELECT r.number FROM bookings b JOIN rooms r ON r.id = b.room_id WHERE b.id = receipts.booking_id),
      room_type   = (SELECT r.type FROM bookings b JOIN rooms r ON r.id = b.room_id WHERE b.id = receipts.booking_id)
    WHERE room_number = '';`);
  migrateReceiptVoidSqlite(raw);
  raw.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_rooms_ical_token ON rooms (ical_token) WHERE ical_token <> '';");
  seedInitialDataSync(raw);
  for (const r of raw.prepare("SELECT id FROM rooms WHERE ical_token = ''").all()) {
    raw.prepare("UPDATE rooms SET ical_token = ? WHERE id = ?").run(randomToken(), r.id);
  }

  // Serialize async transactions on this single SQLite connection so concurrent requests never nest BEGIN.
  let txChain: Promise<unknown> = Promise.resolve();

  const makeClient = (inTx: boolean): DbClient => {
    const client: DbClient = {
      dialect: "sqlite",
      async query<T extends Row = Row>(sql: string, params: unknown[] = []) {
        return raw.prepare(sql).all(...params) as T[];
      },
      async queryOne<T extends Row = Row>(sql: string, params: unknown[] = []) {
        return raw.prepare(sql).get(...params) as T | undefined;
      },
      async execute(sql: string, params: unknown[] = []) {
        const res = raw.prepare(sql).run(...params);
        return { changes: Number(res.changes) };
      },
      async exec(sql: string) {
        raw.exec(sql);
      },
      async transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
        if (inTx) return fn(client);
        const run = txChain.then(async () => {
          raw.exec("BEGIN IMMEDIATE");
          try {
            const result = await fn(makeClient(true));
            raw.exec("COMMIT");
            return result;
          } catch (e) {
            raw.exec("ROLLBACK");
            throw e;
          }
        });
        txChain = run.catch(() => undefined);
        return run;
      },
      async close() {
        raw.close();
      },
    };
    return client;
  };

  return makeClient(false);
}

/**
 * TLS for cloud PostgreSQL. Certificates are verified by default; DATABASE_SSL_CA points to the provider's CA file
 * when it is not in Node's trust store. DATABASE_SSL_INSECURE=true turns checking off (not recommended).
 */
function pgSslOptions(): { rejectUnauthorized: boolean; ca?: string } {
  if (process.env.DATABASE_SSL_INSECURE === "true") {
    console.warn("[db] DATABASE_SSL_INSECURE=true: ไม่ตรวจใบรับรองของ PostgreSQL — ใช้เฉพาะตอนทดสอบเท่านั้น");
    return { rejectUnauthorized: false };
  }
  const caPath = process.env.DATABASE_SSL_CA?.trim();
  return caPath ? { rejectUnauthorized: true, ca: fs.readFileSync(caPath, "utf8") } : { rejectUnauthorized: true };
}

export function openPostgresDatabase(connectionString: string, poolOverride?: PgPoolLike): DbClient {
  const useSsl =
    process.env.DATABASE_SSL === "true" ||
    /sslmode=(require|verify-ca|verify-full)/i.test(connectionString);
  const pool: PgPoolLike =
    poolOverride ??
    new Pool({
      connectionString,
      ssl: useSsl ? pgSslOptions() : undefined,
    });

  let initPromise: Promise<void> | null = null;

  const makeTxClient = (pgClient: PgQueryable): DbClient => {
    const tx: DbClient = {
      dialect: "postgres",
      async query<T extends Row = Row>(sql: string, params: unknown[] = []) {
        const res = await pgClient.query(toPgParams(sql), params);
        return res.rows as T[];
      },
      async queryOne<T extends Row = Row>(sql: string, params: unknown[] = []) {
        const res = await pgClient.query(toPgParams(sql), params);
        return res.rows[0] as T | undefined;
      },
      async execute(sql: string, params: unknown[] = []) {
        const res = await pgClient.query(toPgParams(sql), params);
        return { changes: res.rowCount ?? 0 };
      },
      async exec(sql: string) {
        await pgClient.query(sql);
      },
      async transaction<T>(fn: (inner: DbClient) => Promise<T>) {
        return fn(tx);
      },
      async close() {
        // Released by outer transaction wrapper
      },
    };
    return tx;
  };

  const ensureInit = () => {
    if (!initPromise) {
      initPromise = (async () => {
        await pool.query(SCHEMA_POSTGRES);
        await seedInitialDataAsync(rootWithoutInit);
      })().catch((e) => {
        initPromise = null;
        throw e;
      });
    }
    return initPromise;
  };

  const rootWithoutInit: DbClient = {
    dialect: "postgres",
    async query<T extends Row = Row>(sql: string, params: unknown[] = []) {
      const res = await pool.query(toPgParams(sql), params);
      return res.rows as T[];
    },
    async queryOne<T extends Row = Row>(sql: string, params: unknown[] = []) {
      const res = await pool.query(toPgParams(sql), params);
      return res.rows[0] as T | undefined;
    },
    async execute(sql: string, params: unknown[] = []) {
      const res = await pool.query(toPgParams(sql), params);
      return { changes: res.rowCount ?? 0 };
    },
    async exec(sql: string) {
      await pool.query(sql);
    },
    async transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await fn(makeTxClient(client));
        await client.query("COMMIT");
        return result;
      } catch (e) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw e;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };

  const root: DbClient = {
    dialect: "postgres",
    async query<T extends Row = Row>(sql: string, params: unknown[] = []) {
      await ensureInit();
      return rootWithoutInit.query<T>(sql, params);
    },
    async queryOne<T extends Row = Row>(sql: string, params: unknown[] = []) {
      await ensureInit();
      return rootWithoutInit.queryOne<T>(sql, params);
    },
    async execute(sql: string, params: unknown[] = []) {
      await ensureInit();
      return rootWithoutInit.execute(sql, params);
    },
    async exec(sql: string) {
      await ensureInit();
      return rootWithoutInit.exec(sql);
    },
    async transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
      await ensureInit();
      return rootWithoutInit.transaction(fn);
    },
    async close() {
      await pool.end();
    },
  };

  return root;
}

/** Backwards-compatible helper used by tests to open an isolated SQLite database. */
export function openDatabase(file: string): DbClient {
  return openSqliteDatabase(file);
}

const g = globalThis as unknown as { __pmsDb?: DbClient };

/** One database adapter per server process (survives Next.js hot reload in dev). */
export function getDb(): DbClient {
  if (!g.__pmsDb) {
    if (detectDialect() === "postgres") {
      g.__pmsDb = openPostgresDatabase(process.env.DATABASE_URL!.trim());
    } else {
      g.__pmsDb = openSqliteDatabase(process.env.PMS_DB_PATH ?? path.join(process.cwd(), "data", "pms.db"));
    }
  }
  return g.__pmsDb;
}

/** For tests: swap in a fresh SQLite or mock PostgreSQL database. */
export function setDb(db: DbClient | undefined) {
  g.__pmsDb = db;
}

/** Runs `fn` atomically (SQLite: BEGIN IMMEDIATE, PostgreSQL: dedicated PoolClient BEGIN/COMMIT). */
export function transaction<T>(fn: (db: DbClient) => Promise<T>): Promise<T> {
  return getDb().transaction(fn);
}

/**
 * On PostgreSQL, takes a row-level lock on the room inside the active transaction so concurrent
 * check-then-insert booking requests for the same room serialize without race conditions.
 * On SQLite, BEGIN IMMEDIATE already acquires the write lock.
 */
export async function lockRoom(tx: DbClient, roomId: number): Promise<void> {
  if (tx.dialect === "postgres") {
    await tx.queryOne("SELECT id FROM rooms WHERE id = ? FOR UPDATE", [roomId]);
  }
}

/**
 * PostgreSQL: row lock on one booking, taken BEFORE reading it, so two clerks changing the same booking at once
 * run one after the other and the second one sees the first one's result (no cancelled booking flipping to checked-in).
 * Always lock the booking first and its room(s) after, so every path takes locks in the same order.
 */
export async function lockBooking(tx: DbClient, bookingId: number): Promise<void> {
  if (tx.dialect === "postgres") {
    await tx.queryOne("SELECT id FROM bookings WHERE id = ? FOR UPDATE", [bookingId]);
  }
}

/** Locks all candidate rooms of a room type on PostgreSQL during public auto-assignment booking. */
export async function lockRoomsByType(tx: DbClient, roomType: string): Promise<void> {
  if (tx.dialect === "postgres") {
    await tx.query("SELECT id FROM rooms WHERE type = ? FOR UPDATE", [roomType]);
  }
}

export type { PoolClient };
