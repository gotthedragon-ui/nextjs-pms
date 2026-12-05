// Unit & adapter tests for dual SQLite + PostgreSQL support and staff auth crypto.
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createSessionToken, hashPassword, verifyPassword, verifySessionToken } from "../lib/auth-crypto.ts";
import {
  SCHEMA_POSTGRES,
  detectDialect,
  lockRoom,
  lockRoomsByType,
  openDatabase,
  openPostgresDatabase,
  setDb,
  toPgParams,
  type PgPoolLike,
} from "../lib/db.ts";
import { ApiError } from "../lib/errors.ts";
import { createBooking, listRooms } from "../lib/service.ts";

afterEach(() => setDb(undefined));

test("detectDialect switches between sqlite (default) and postgres (DATABASE_URL)", () => {
  assert.equal(detectDialect({}), "sqlite");
  assert.equal(detectDialect({ DATABASE_URL: "" }), "sqlite");
  assert.equal(detectDialect({ DATABASE_URL: "sqlite://local.db" }), "sqlite");
  assert.equal(detectDialect({ DATABASE_URL: "postgres://user:pass@localhost:5432/pms" }), "postgres");
  assert.equal(detectDialect({ DATABASE_URL: "postgresql://user:pass@db.example.com:5432/pms?sslmode=require" }), "postgres");
  assert.equal(detectDialect({ DATABASE_URL: "POSTGRESQL://host/db" }), "postgres");
});

test("toPgParams translates ? placeholders to $1, $2 without touching strings or SQL comments", () => {
  assert.equal(
    toPgParams("SELECT * FROM bookings WHERE room_id = ? AND check_in < ? AND check_out > ?"),
    "SELECT * FROM bookings WHERE room_id = $1 AND check_in < $2 AND check_out > $3",
  );
  assert.equal(
    toPgParams("SELECT * FROM bookings WHERE note = 'what? it''s fine?' AND id = ? -- keep ? in comment\nAND status = ?"),
    "SELECT * FROM bookings WHERE note = 'what? it''s fine?' AND id = $1 -- keep ? in comment\nAND status = $2",
  );
});

test("SCHEMA_POSTGRES and db/schema.postgres.sql contain all 7 tables and BOOKING_OVERLAP trigger", () => {
  const fileSql = fs.readFileSync(path.join(process.cwd(), "db", "schema.postgres.sql"), "utf8");
  for (const sql of [SCHEMA_POSTGRES, fileSql]) {
    for (const token of [
      "CREATE TABLE IF NOT EXISTS rooms",
      "CREATE TABLE IF NOT EXISTS bookings",
      "CREATE TABLE IF NOT EXISTS receipts",
      "CREATE TABLE IF NOT EXISTS channel_sync_logs",
      "CREATE TABLE IF NOT EXISTS users",
      "CREATE TABLE IF NOT EXISTS housekeeping_logs",
      "CREATE TABLE IF NOT EXISTS audit_logs",
      "prevent_booking_overlap()",
      "RAISE EXCEPTION 'BOOKING_OVERLAP'",
      "BEFORE INSERT OR UPDATE OF room_id, check_in, check_out, status ON bookings",
    ]) {
      assert.ok(sql.includes(token), `expected PostgreSQL schema to include: ${token}`);
    }
  }
});

test("auth-crypto hashes passwords with scrypt and signs/verifies session tokens safely", () => {
  const h1 = hashPassword("secret-1234");
  const h2 = hashPassword("secret-1234");
  assert.notEqual(h1, h2); // unique random salts
  assert.equal(verifyPassword("secret-1234", h1), true);
  assert.equal(verifyPassword("wrong", h1), false);
  assert.equal(verifyPassword("secret-1234", "invalid-format"), false);

  const now = Date.now();
  const user = { id: 1, username: "manager", displayName: "ผู้จัดการ", role: "manager" as const };
  const token = createSessionToken(user, now);
  assert.deepEqual(verifySessionToken(token, now + 1000), user);
  assert.equal(verifySessionToken(token + "tampered", now + 1000), null);
  assert.equal(verifySessionToken(token, now + 8 * 86_400_000), null); // expired
});

/** Creates a mock PostgreSQL pool recording SQL statements and transaction lifecycle. */
function makeMockPgPool(options: { throwOverlapOnInsert?: boolean } = {}) {
  const queries: { text: string; values?: unknown[]; client: "pool" | "tx" }[] = [];
  let roomCount = 0;
  let userCount = 0;
  let auditCount = 0;
  let released = 0;
  let ended = false;

  const execQuery = async (client: "pool" | "tx", text: string, values?: unknown[]) => {
    queries.push({ text: text.trim(), values, client });
    const t = text.trim();

    if (t.startsWith("CREATE TABLE") || t === "BEGIN" || t === "COMMIT" || t === "ROLLBACK") {
      return { rows: [], rowCount: 0 };
    }
    if (t === "SELECT COUNT(*) AS n FROM rooms") {
      return { rows: [{ n: String(roomCount) }], rowCount: 1 };
    }
    if (t.startsWith("INSERT INTO rooms")) {
      roomCount++;
      return { rows: [{ id: roomCount }], rowCount: 1 };
    }
    if (t === "SELECT COUNT(*) AS n FROM users") {
      return { rows: [{ n: String(userCount) }], rowCount: 1 };
    }
    if (t.startsWith("INSERT INTO users")) {
      userCount++;
      return { rows: [{ id: userCount }], rowCount: 1 };
    }
    if (t.startsWith("INSERT INTO audit_logs")) {
      auditCount++;
      return { rows: [{ id: auditCount }], rowCount: 1 };
    }
    if (t === "SELECT * FROM rooms WHERE id = $1") {
      return {
        rows: [
          {
            id: values?.[0] ?? 1,
            number: "205",
            type: "Deluxe",
            rate: 1800,
            status: "clean",
            status_updated_at: "2026-12-01T00:00:00.000Z",
          },
        ],
        rowCount: 1,
      };
    }
    if (t.includes("FOR UPDATE")) {
      return { rows: [{ id: 1 }], rowCount: 1 };
    }
    if (t.includes("FROM bookings b JOIN rooms r") && t.includes("LIMIT 1")) {
      return { rows: [], rowCount: 0 };
    }
    if (t.startsWith("INSERT INTO bookings")) {
      if (options.throwOverlapOnInsert) {
        throw new Error("BOOKING_OVERLAP");
      }
      return { rows: [{ id: 42 }], rowCount: 1 };
    }
    if (t.includes("FROM bookings b JOIN rooms r") && t.includes("WHERE b.id = $1")) {
      return {
        rows: [
          {
            id: 42,
            room_id: 23,
            room_number: "205",
            guest_name: "สมชาย พีจี",
            contact: "081-000-0000",
            guests: 2,
            check_in: "2026-12-24",
            check_out: "2026-12-27",
            rate: 1800,
            source: "walk-in",
            note: "",
            status: "confirmed",
            created_at: "2026-12-01T00:00:00.000Z",
            checked_in_at: null,
            checked_out_at: null,
            external_ref: "",
          },
        ],
        rowCount: 1,
      };
    }
    return { rows: [], rowCount: 0 };
  };

  const pool: PgPoolLike = {
    query: (text, values) => execQuery("pool", text, values),
    connect: async () => ({
      query: (text, values) => execQuery("tx", text, values),
      release: () => {
        released++;
      },
    }),
    end: async () => {
      ended = true;
    },
  };

  return { pool, queries, getStats: () => ({ roomCount, userCount, auditCount, released, ended }) };
}

test("PostgreSQL adapter initializes schema + seeds 30 rooms & 3 staff once, locks room FOR UPDATE, and logs audit", async () => {
  const mock = makeMockPgPool();
  const db = openPostgresDatabase("postgresql://minipms:minipms@localhost:5432/mini_pms", mock.pool);
  setDb(db);

  const created = await createBooking({
    roomId: 23,
    guestName: "สมชาย พีจี",
    contact: "081-000-0000",
    guests: 2,
    checkIn: "2026-12-24",
    checkOut: "2026-12-27",
  });

  assert.equal(created.id, 42);
  assert.equal(created.roomNumber, "205");
  assert.equal(created.rate, 1800);
  assert.equal(mock.getStats().roomCount, 30);
  assert.equal(mock.getStats().userCount, 3);
  assert.equal(mock.getStats().auditCount, 1);

  assert.equal(mock.queries.filter((q) => q.text.startsWith("CREATE TABLE")).length, 1);
  assert.ok(
    mock.queries.some((q) => q.client === "tx" && q.text === "SELECT id FROM rooms WHERE id = $1 FOR UPDATE" && q.values?.[0] === 23),
  );
  assert.ok(mock.queries.some((q) => q.client === "tx" && q.text.startsWith("INSERT INTO bookings") && q.text.includes("RETURNING id")));
  assert.equal(mock.queries.filter((q) => q.text === "BEGIN").length, 3); // rooms seed + users seed + createBooking
  assert.equal(mock.queries.filter((q) => q.text === "COMMIT").length, 3);
  assert.equal(mock.getStats().released, 3);

  await db.transaction(async (tx) => {
    await lockRoom(tx, 1);
    await lockRoomsByType(tx, "Deluxe");
  });
  assert.ok(mock.queries.some((q) => q.text === "SELECT id FROM rooms WHERE type = $1 FOR UPDATE" && q.values?.[0] === "Deluxe"));

  await db.close();
  assert.equal(mock.getStats().ended, true);
});

test("PostgreSQL trigger BOOKING_OVERLAP maps to 409 booking_overlap and rolls back + releases client", async () => {
  const mock = makeMockPgPool({ throwOverlapOnInsert: true });
  const db = openPostgresDatabase("postgresql://minipms:minipms@localhost:5432/mini_pms", mock.pool);
  setDb(db);

  await assert.rejects(
    () =>
      createBooking({
        roomId: 23,
        guestName: "ชนทริกเกอร์",
        guests: 2,
        checkIn: "2026-12-24",
        checkOut: "2026-12-27",
      }),
    (e: unknown) => e instanceof ApiError && e.status === 409 && e.code === "booking_overlap",
  );

  assert.equal(mock.queries.filter((q) => q.text === "ROLLBACK").length, 1);
  assert.equal(mock.getStats().released, 3); // rooms seed + users seed + failed booking tx
  await db.close();
});

test("SQLite serializes concurrent async transactions cleanly so overlapping bookings never both succeed", async () => {
  const db = openDatabase(":memory:");
  setDb(db);
  const rooms = await listRooms();
  const r205 = rooms.find((r) => r.number === "205")!.id;

  const results = await Promise.allSettled([
    createBooking({ roomId: r205, guestName: "Guest A", guests: 2, checkIn: "2026-12-24", checkOut: "2026-12-27" }),
    createBooking({ roomId: r205, guestName: "Guest B", guests: 2, checkIn: "2026-12-25", checkOut: "2026-12-28" }),
  ]);

  const fulfilled = results.filter((r) => r.status === "fulfilled");
  const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.ok(rejected[0].reason instanceof ApiError);
  assert.equal((rejected[0].reason as ApiError).status, 409);
  assert.equal((rejected[0].reason as ApiError).code, "booking_overlap");
  await db.close();
});
