# BUTIK HOTEL — Mini PMS ระบบจัดการห้องพักโรงแรมบูติก 30 ห้อง

เว็บแอปแทน Excel และกระดานไวท์บอร์ดหน้าเคาน์เตอร์ สำหรับจองห้องพัก ตรวจห้องว่าง เช็คอิน/เช็คเอาท์ แจ้งแม่บ้านเรียลไทม์ ออกใบเสร็จรับเงิน เชื่อม Agoda/Booking.com รับจองตรงหน้าเว็บ ย้ายการจองล่วงหน้าจาก Excel และสรุปรายงานประจำเดือน

> เอกสารการตัดสินใจเชิง Product, User Stories, Acceptance Criteria และตัวชี้วัดความสำเร็จอยู่ใน **[PRODUCT.md](./PRODUCT.md)**

### สารบัญ
1. [วิธีติดตั้งและรันบนเครื่องใหม่ ทีละขั้น พร้อมข้อมูลตัวอย่างห้องพัก](#1-วิธีติดตั้งและรันบนเครื่องใหม่-ทีละขั้น-พร้อมข้อมูลตัวอย่างห้องพัก)
2. [เหตุผลที่เลือกเทคโนโลยีและวิธีกันการจองซ้อน](#2-เหตุผลที่เลือกเทคโนโลยีและวิธีกันการจองซ้อน)
3. [สิ่งที่ทำไม่ทัน และถ้ามีเวลาเพิ่มจะทำอะไรต่อ](#3-สิ่งที่ทำไม่ทัน-และถ้ามีเวลาเพิ่มจะทำอะไรต่อ)
4. [คู่มือหน้าจอทั้งหมดและ REST API Reference](#4-คู่มือหน้าจอทั้งหมดและ-rest-api-reference)

---

## 1. วิธีติดตั้งและรันบนเครื่องใหม่ ทีละขั้น พร้อมข้อมูลตัวอย่างห้องพัก

### ข้อกำหนดเครื่อง (Prerequisites)
- **Node.js 22.18 ขึ้นไป** (แนะนำ LTS ล่าสุด — ดาวน์โหลดที่ https://nodejs.org)
- **ไม่ต้องติดตั้งฐานข้อมูลแยก** สำหรับการรันปกติ เพราะโหมดเริ่มต้นใช้ **SQLite** ที่มากับ Node (`node:sqlite`) — และสามารถสลับไปใช้ **PostgreSQL** ได้ทันทีเมื่อกำหนด `DATABASE_URL`

### ขั้นที่ 1 — ตรวจเวอร์ชัน Node.js และดาวน์โหลดโค้ด
```bash
node -v                  # ต้องได้ v22.18.0 ขึ้นไป
git clone <ลิงก์ repo นี้>
cd nextjs-pms
```

### ขั้นที่ 2 — ติดตั้งแพ็กเกจ
```bash
npm install
```
> **หมายเหตุ Windows PowerShell:** หากขึ้นข้อความ `npm.ps1 cannot be loaded because running scripts is disabled`  
> ให้รัน `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` ครั้งเดียว หรือใช้ `npm.cmd` แทน `npm` ในทุกคำสั่ง

### ขั้นที่ 3 — เตรียมข้อมูลตัวอย่าง (ห้องพัก 30 ห้อง + การจองตัวอย่าง)
**ห้องพัก 30 ห้องตามโจทย์จะถูกสร้างให้อัตโนมัติ** ทันทีที่เปิดระบบครั้งแรก (ทั้ง SQLite และ PostgreSQL):

| ประเภทห้อง | จำนวน | เลขห้อง | ราคาต่อคืน |
|---|---:|---|---:|
| **Standard** | 18 ห้อง | `101` – `118` | 1,200 ฿ |
| **Deluxe** | 10 ห้อง | `201` – `210` | 1,800 ฿ |
| **Suite** | 2 ห้อง | `301` – `302` | 3,500 ฿ |
| **รวมทั้งหมด** | **30 ห้อง** | | |

นอกจากนี้ แนะนำให้รันคำสั่งเติมข้อมูลการจองตัวอย่างรอบ ๆ วันปัจจุบันเพื่อให้เห็นทุกหน้าจอทันที:
```bash
npm run seed:demo
```
**ข้อมูลตัวอย่างที่ `seed:demo` สร้างให้:**
- แขกที่กำลังเข้าพักอยู่ (เช็คอินแล้ว) 5 ห้อง รวมถึงห้องที่เช็คเอาท์วันนี้ (`101`, `102`)
- แขกที่จะเข้าพักวันนี้ 3 ห้อง รวมถึงห้องที่แขกเก่าออกและแขกใหม่เข้าวันเดียวกัน (`101`, `102`) เพื่อทดลองกฎเช็คอิน
- การจองล่วงหน้าจากหลายช่องทาง: โทรศัพท์, LINE, Agoda (พร้อม Log ซิงก์), Booking.com และลูกค้าจองตรงผ่านเว็บ (`/book`)
- การจองเดือนก่อนที่เช็คเอาท์แล้วพร้อม **ใบเสร็จรับเงินตัวอย่าง 1 ฉบับ** (`RCP-2569-0001`) และ **ห้องรอทำความสะอาด (`108`)** บนหน้าแม่บ้าน

> **ต้องการเริ่มฐานข้อมูลใหม่ (Reset SQLite):** ลบไฟล์ `data/pms.db` แล้วรัน `npm run seed:demo` ใหม่  
> - PowerShell: `Remove-Item data\pms.db* -ErrorAction SilentlyContinue; npm.cmd run seed:demo`  
> - macOS / Linux: `rm -f data/pms.db* && npm run seed:demo`

### ขั้นที่ 4 — รันระบบ
**โหมดพัฒนา (Development):**
```bash
npm run dev
```
เปิดเบราว์เซอร์ที่ **http://localhost:3000** (หากพอร์ต 3000 ถูกใช้งานอยู่ ให้รัน `npx next dev -p 3001`)

**โหมดใช้งานจริงในโรงแรม (Production + เปิดให้มือถือแม่บ้านเข้าผ่าน Wi-Fi วงเดียวกัน):**
```bash
npm run build
npm run start:lan
```
แล้วเปิด `http://<IP เครื่องเคาน์เตอร์>:3000/housekeeping` บนมือถือแม่บ้าน

### ขั้นที่ 5 — เข้าสู่ระบบพนักงาน (แยกสิทธิ์ตามตำแหน่ง)
เมื่อเปิด `http://localhost:3000` ระบบจะพาไปหน้าล็อกอิน `/login` โดยมีบัญชีพนักงานเริ่มต้น **3 ตำแหน่ง** ในโหมดพัฒนา (`npm run dev`) รหัสผ่านคือ `1234` และมีปุ่มคลิกเข้าทดสอบบนหน้าจอ — **ในโหมด production ปุ่มนี้ไม่แสดงและไม่ใช้ `1234`** (ดู "ขึ้นเซิร์ฟเวอร์จริง" ด้านล่าง):

| ตำแหน่ง | ชื่อผู้ใช้ (`username`) | รหัสผ่าน | หน้าที่เข้าใช้งานได้ |
|---|---|---|---|
| **ผู้จัดการ** | `manager` | `1234` | ทุกหน้า: หน้าแรก, ผังห้อง, จอง, แม่บ้าน, ใบเสร็จ, รายงาน (+Export CSV), Agoda/Booking, จัดการห้องพัก, ย้ายไฟล์ Excel (`/import`), ประวัติการแก้ไข (`/audit`) |
| **พนักงานต้อนรับ** | `frontdesk` | `1234` | หน้าแรก, ผังห้อง 14/30 วัน, ค้นหาห้องว่าง, รายการจอง, แม่บ้าน, ใบเสร็จ (+Export CSV), Agoda/Booking |
| **แม่บ้าน** | `housekeeping` | `1234` | หน้างานแม่บ้านเรียลไทม์ (`/housekeeping`) และอัปเดตสถานะความสะอาด/แจ้งซ่อม |

- **หน้าจองตรงสำหรับลูกค้า:** เข้าได้ทันทีโดยไม่ต้องล็อกอินที่ **http://localhost:3000/book**
- **ย้ายการจองล่วงหน้า 400 รายการจาก Excel:** ล็อกอิน `manager` → เมนู **ย้ายข้อมูลจาก Excel** (`/import`) รองรับไฟล์ `.xlsx` และ `.csv` (หรือรันผ่าน CLI ด้วย `npm run import:csv -- path/to/bookings.xlsx --dry-run`)

### ขั้นที่ 6 — รันชุดทดสอบอัตโนมัติ (ยืนยันว่าระบบทำงานได้ครบ)
```bash
npm test             # 63 tests: กฎธุรกิจ, auth-crypto, SQLite/PostgreSQL adapter, service, turnaround, audit, Excel/CSV import, security fixes
npm run lint         # ตรวจ ESLint (ต้อง 0 error)
npx tsc --noEmit     # ตรวจ TypeScript (ต้อง 0 error)
npm run build        # บิลด์ production (42 routes)
npm run test:http    # 6 HTTP integration suites: ล็อกอิน 401/403, REST CRUD, กันจองซ้อน 409, อัปโหลด .xlsx, CSV export, SSR 200/404
```

### ขึ้นเซิร์ฟเวอร์จริง (production) — ค่าที่ต้องตั้ง
สร้าง `.env.local` (หรือ env ของเซิร์ฟเวอร์) ก่อน `npm run build && npm start`:
```env
# บังคับ: ยาว ≥ 32 ตัว ถ้าไม่ตั้ง ระบบไม่ยอมเริ่ม (กันการปลอมคุกกี้ผู้จัดการ)
PMS_AUTH_SECRET=<ผลจาก node -e "console.log(require('crypto').randomBytes(32).toString('hex'))">
# ไม่บังคับ: รหัสชั่วคราวของบัญชีเริ่มต้น — ไม่ตั้ง = ระบบสุ่มให้แต่ละบัญชีและพิมพ์ไว้ใน log ครั้งเดียว
PMS_INITIAL_PASSWORD=<รหัสชั่วคราว>
```
- เข้าสู่ระบบครั้งแรกทุกบัญชีจะถูกพาไปหน้า **ตั้งรหัสผ่านใหม่** (`/account/password`) ก่อนใช้งานส่วนอื่น (รหัสใหม่ ≥ 8 ตัว ห้ามมีชื่อผู้ใช้อยู่ในรหัส)
- ใส่รหัสผิด 5 ครั้งใน 15 นาทีจากเครื่องเดียว หรือ 20 ครั้งรวมทุกเครื่อง ชื่อผู้ใช้นั้นจะถูกล็อกชั่วคราวจนครบ 15 นาที
- ถ้าย้ายฐานข้อมูลเดิมขึ้นเซิร์ฟเวอร์จริง บัญชีที่ยังใช้รหัสง่าย ๆ อย่าง `1234` จะถูกบังคับให้ตั้งรหัสใหม่ตอนล็อกอิน
- ลิงก์ปฏิทินที่ให้ Agoda / Booking.com อยู่ที่เมนู **Agoda/Booking** เป็นลิงก์สุ่มต่อห้อง (`/api/ical/<token>`) ไม่มีชื่อแขก ถ้าลิงก์หลุด ผู้จัดการกด **สร้างลิงก์ใหม่** ได้
- หน้าจองตรง `/book`: จองได้ 3 ครั้งต่อเครื่องต่อชั่วโมง (รวมทั้งเว็บไม่เกิน 30 ครั้งต่อชั่วโมง), ล่วงหน้าไม่เกิน 365 วัน, สูงสุด 14 คืน · การจองจากเว็บขึ้นที่หน้าแรกในหัวข้อ **จองผ่านเว็บ · รอโทรยืนยัน**

### (ทางเลือก) สลับไปใช้ฐานข้อมูล PostgreSQL
ระบบสลับจาก SQLite ไป PostgreSQL อัตโนมัติเมื่อกำหนด `DATABASE_URL` (ดูตัวอย่างใน `.env.example`):
```bash
# 1) เปิด PostgreSQL 16 ด้วย Docker (โหลด db/schema.postgres.sql ให้อัตโนมัติ)
docker compose up -d
```
สร้างไฟล์ `.env.local`:
```env
DATABASE_URL=postgresql://minipms:minipms@localhost:5432/mini_pms
# หากใช้ Cloud PostgreSQL ที่บังคับ SSL (Supabase / Neon / Render / RDS):
# DATABASE_SSL=true
# DATABASE_SSL_CA=./certs/prod-ca.crt   # ถ้าผู้ให้บริการใช้ CA ของตัวเอง (ระบบตรวจใบรับรองเสมอ)
```
จากนั้นรัน `npm run dev` หรือ `npm run build && npm run start` (และ `npm run seed:demo` ได้เช่นเดียวกับ SQLite) ระบบจะสร้างตารางทั้ง 7 ตาราง, PL/pgSQL trigger, ห้อง 30 ห้อง และบัญชีพนักงาน 3 ตำแหน่งให้อัตโนมัติ

---

## 2. เหตุผลที่เลือกเทคโนโลยีและวิธีกันการจองซ้อน

### 2.1 เหตุผลที่เลือกเทคโนโลยี (Technology Choices & Trade-offs)

| เทคโนโลยีที่เลือก | เหตุผลที่เลือก (เทียบกับทางเลือกอื่น) |
|---|---|
| **Next.js 15 (App Router) + TypeScript** | หน้าเว็บ (SSR) และ REST API อยู่ในโปรเจกต์เดียว รันคำสั่งเดียวจบ ไม่ต้องดูแล 2 เซิร์ฟเวอร์แยก (เช่น Express + React) และใช้ TypeScript types ชุดเดียวกันทั้งหน้าเว็บและ API ลดบั๊กข้อมูลไม่ตรงกัน |
| **SQL แบบคู่: SQLite (`node:sqlite`) + PostgreSQL (`pg`)** | ปัญหาหลักของโรงแรมคือ **การจองซ้อน** จึงจำเป็นต้องใช้ฐานข้อมูล SQL ที่มี ACID Transaction, Foreign Key, CHECK Constraint และ Trigger (ไม่เลือก NoSQL/JSON file) · เลือก **SQLite เป็นค่าเริ่มต้น** เพื่อให้โรงแรม 30 ห้องรันบนเครื่องเคาน์เตอร์เดี่ยวได้ทันทีแบบ zero-config (และไม่ต้อง compile native addon บน Windows) ขณะเดียวกันออกแบบ `DbClient` ใน `lib/db.ts` ให้สลับไป **PostgreSQL** ได้ทันทีผ่าน `DATABASE_URL` เมื่อขึ้น Cloud หรือใช้งานหลายเครื่องพร้อมกัน |
| **SQL ตรงแบบ Parameterized Query (ไม่ใช้ ORM)** | ตารางมี 7 ตารางชัดเจน การเขียน SQL ตรง ๆ ทำให้คุม Transaction (`BEGIN IMMEDIATE` / `SELECT ... FOR UPDATE`) และ Database Trigger กันจองซ้อนได้โปร่งใสทุกบรรทัด อ่านง่าย และไม่ต้องรันขั้นตอน `prisma generate` บนเครื่องใหม่ |
| **แยกกฎธุรกิจบริสุทธิ์ไว้ใน `lib/logic.ts` (0 import)** | โค้ดตรวจความถูกต้อง, สูตรเช็กวันซ้อน, คำนวณราคา, สถานะ และแปลงวันที่ พ.ศ. รันได้เหมือนกันทั้งบนเบราว์เซอร์ (แจ้งเตือนทันทีใต้ช่องกรอก), ใน REST API (ตรวจจริงก่อนเขียน DB), และใน `node --test` |
| **Design Token ใน `app/globals.css` (ไม่ใช้ UI Library หนัก)** | คุมสีสถานะการจอง/สถานะห้องให้คงที่ทั้งระบบจากตัวแปร `:root` ชุดเดียว (ธีม *เคาน์เตอร์ต้อนรับ*) รองรับ Responsive มือถือแม่บ้านและสั่งพิมพ์ใบเสร็จ/รายงานได้โดยไม่ต้องแบก bundle ใหญ่ |
| **Auth ด้วย Node `node:crypto` (scrypt + HMAC-SHA256 Cookie)** | ไม่ต้องพึ่ง auth library ซับซ้อน แฮชรหัสผ่านด้วย `scrypt` + random salt และเซ็นคุกกี้ `HttpOnly` ตรวจด้วย `timingSafeEqual` ทำงานได้ทั้ง `localhost`, LAN Wi-Fi และ HTTPS |
| **`exceljs` เฉพาะฝั่งเซิร์ฟเวอร์ (`/api/import/*`)** | ให้ผู้จัดการอัปโหลดไฟล์ Excel (`.xlsx`) ได้ตรง ๆ โดยไม่ต้องแปลงไฟล์เอง พร้อม fallback อ่าน `.csv` รหัสภาษาไทย Windows-874 จาก Excel บน Windows |

### โครงสร้างโค้ด (Separation of Concerns)
```text
lib/logic.ts           กฎธุรกิจล้วน ๆ (0 import): validation, overlap, ราคา, สถานะ, รายงาน, CSV, วันที่ พ.ศ./Excel
lib/auth-crypto.ts     แฮชรหัสผ่าน (scrypt) + เซ็น/ตรวจคุกกี้เซสชัน (HMAC-SHA256)
lib/auth.ts            ตรวจสิทธิ์หน้าเว็บ (requirePageUser) และ API (requireApiUser)
lib/db.ts              ตัวเชื่อมต่อฐานข้อมูลคู่ (SQLite + PostgreSQL), 7 ตาราง, Trigger, Transaction, FOR UPDATE lock
db/schema.postgres.sql สคีมา PostgreSQL + PL/pgSQL trigger สำหรับรันเดี่ยวหรือ Docker init
lib/spreadsheet.ts     อ่านไฟล์ .xlsx/.csv (UTF-8 & Windows-874) และสร้างไฟล์ตัวอย่าง .xlsx/.csv
lib/service.ts         ชั้นบริการเดียวที่แตะฐานข้อมูล (async): CRUD, กันจองซ้อน, Turnaround, Audit Log, Export, Import
lib/http.ts            แปลง ApiError เป็น HTTP response มาตรฐาน (400/401/403/404/409), อ่าน JSON/ID อย่างปลอดภัย
app/api/**             REST API Route Handlers (ตรวจสิทธิ์ → เรียก lib/service.ts)
app/**/page.tsx        Server Components (รวม app/error.tsx และ app/not-found.tsx)
components/            Client Components — เขียนข้อมูลผ่าน REST API เท่านั้น (ไม่ใช้ Server Actions)
scripts/               seed-demo.ts (ข้อมูลตัวอย่าง) และ import-csv.ts (CLI ย้ายไฟล์ Excel/CSV)
tests/                 logic.test.ts, db.test.ts, api.test.ts (45 tests) และ http.test.ts (6 HTTP/SSR suites)
```

---

### 2.2 วิธีกันการจองซ้อน (3 ชั้น — Defense in Depth)

```text
[1. หน้าเว็บ / กฎกลาง lib/logic.ts]
   ปิดเลือกห้องที่ไม่ว่างล่วงหน้า + ใช้ช่วงพักครึ่งเปิด [check_in, check_out)
                         │
                         ▼  (ไม่ไว้ใจหน้าเว็บ — ตรวจจริงทุกครั้งที่ API)
[2. REST API + Atomic Transaction & Lock (lib/service.ts)]
   • SQLite:     จัดคิว async transaction + BEGIN IMMEDIATE (จองสิทธิ์เขียนก่อนอ่าน)
   • PostgreSQL: Dedicated PoolClient BEGIN + SELECT id FROM rooms WHERE id = $1 FOR UPDATE
                 (กรณีย้ายห้อง ล็อกห้องเดิมและห้องใหม่เรียงตาม id น้อย→มาก เพื่อกัน Deadlock)
   → ตรวจ overlap ในห้องเดียวกัน (ยกเว้นสถานะ cancelled) → ถ้าชนตอบ 409 booking_overlap
                         │
                         ▼  (ปราการด่านสุดท้าย แม้ข้าม API หรือมีบั๊กในโค้ด)
[3. Database Trigger (lib/db.ts & db/schema.postgres.sql)]
   • SQLite:     bookings_no_overlap_insert / bookings_no_overlap_update → RAISE(ABORT, 'BOOKING_OVERLAP')
   • PostgreSQL: prevent_booking_overlap() BEFORE INSERT OR UPDATE      → RAISE EXCEPTION 'BOOKING_OVERLAP'
```

**รายละเอียดกฎการซ้อนทับ:**
- ช่วงเข้าพักเป็นแบบ **ครึ่งเปิด `[check_in, check_out)`** (วันเช็คเอาท์ไม่คิดเงินและไม่บล็อกแขกถัดไป)
- สองการจองชนกันก็ต่อเมื่ออยู่ **ห้องเดียวกัน**, ทั้งคู่มีสถานะ **ไม่ใช่ `cancelled`**, และ `A.check_in < B.check_out AND B.check_in < A.check_out`
- **กรณีพิเศษที่รองรับครบ:**
  - แขกเดิมออกวันที่ 27 + แขกใหม่เข้าวันที่ 27 ห้องเดียวกัน → **ไม่ชน (อนุญาตตามกฎโรงแรม)**
  - การจองที่ยกเลิกแล้ว (`cancelled`) → **คืนห้องทันที จองทับวันเดิมได้**
  - การแก้ไขการจอง (`PATCH /api/bookings/:id`) → **ยกเว้น `id` ของตัวเอง** เพื่อไม่ให้ชนตัวเอง แต่ถ้าขยับวันหรือย้ายห้องไปชนใบอื่นจะได้ `409`
  - **ครอบคลุมทุกช่องทางที่เขียนการจอง:** จองหน้าเคาน์เตอร์ (`POST /api/bookings`), แก้ไขการจอง (`PATCH /api/bookings/:id`), ซิงก์ Agoda/Booking.com (`POST /api/channels/sync`), แขกจองตรง (`POST /api/public/bookings` ล็อกห้องว่างตามประเภทด้วย `FOR UPDATE`), และนำเข้า Excel (`POST /api/import/commit` + CLI)

**วิธีพิสูจน์การกันจองซ้อนทันที:**
- รัน `npm test` — มีเคสทดสอบครบทั้งการจองชนกัน (`409`), แก้ไขจนชน (`409`), ยิงจองพร้อมกันด้วย `Promise.allSettled` (ผ่านได้ 1 ชน 1), และการ `INSERT`/`UPDATE` ลง SQL ตรง ๆ ข้าม API ที่ถูก Trigger ปฏิเสธ (`BOOKING_OVERLAP`)

---

## 3. สิ่งที่ทำไม่ทัน และถ้ามีเวลาเพิ่มจะทำอะไรต่อ

### สิ่งที่ตั้งใจเลื่อนไว้เฟสถัดไป (เรียงตามความสำคัญ)

| ลำดับ | สิ่งที่ยังไม่ทำ / จะทำต่อ | สถานะปัจจุบันในระบบ | เหตุผลที่เลื่อนและแนวทางทำต่อเมื่อมีเวลาเพิ่ม |
|---|---|---|---|
| **1** | **หน้าจัดการบัญชีพนักงานรายบุคคล + เปลี่ยนรหัสผ่านเอง** | มีบัญชีแยกสิทธิ์ 3 ตำแหน่ง (`manager`, `frontdesk`, `housekeeping`) + บันทึก Audit Log แล้ว | ช่วงเปลี่ยนผ่านจาก Excel เน้นเริ่มใช้งานให้เร็วที่สุด · เฟสถัดไปจะเพิ่มหน้าสร้าง/ปิดบัญชีรายบุคคล, เปลี่ยนรหัสผ่านเอง และตาราง Session revocation เพื่อบันทึก Audit Log ระบุชื่อพนักงานแต่ละคนได้ละเอียดขึ้น |
| **2** | **ระบบรับชำระเงินออนไลน์ (Payment Gateway) และนโยบายมัดจำ/คืนเงิน** | หน้าจองตรง `/book` ใช้งานได้แล้วโดยใช้นโยบาย *ชำระเงินที่เคาน์เตอร์วันเช็คอิน* | ต้องเชื่อมผู้ให้บริการชำระเงิน (เช่น Omise / Stripe PromptPay), ทำ Webhook ตรวจสอบยอด และกำหนดสถานะ `pending_payment` ที่มีตัวนับเวลาคืนห้องอัตโนมัติหากแขกไม่โอนเงิน |
| **3** | **ใบกำกับภาษีเต็มรูปแบบ (e-Tax Invoice) และใบลดหนี้/ยกเลิกใบเสร็จ** | ออกใบเสร็จรับเงิน / ใบกำกับภาษีอย่างย่อ (เลือกแยก VAT 7%) พร้อมรันเลขที่และ Export CSV ได้แล้ว | ต้องรอแบบฟอร์มและเลขทะเบียนภาษีจริงจากฝ่ายบัญชีโรงแรม · เฟสถัดไปจะรองรับที่อยู่นิติบุคคล สาขา ใบกำกับภาษีเต็มรูป และใบลดหนี้โดยคงลำดับเลขรันตามกฎหมายสรรพากร |
| **4** | **Channel Manager แบบ Real-time 2-Way XML/API** | เชื่อม Agoda / Booking.com ผ่าน iCal (`.ics`) 2 ทางฟรี + Log แจ้งเตือนชนกันได้แล้ว | การเชื่อม XML 2-Way ต้องสมัครพาร์ตเนอร์และมีค่าบริการรายเดือน · จะต่อยอดเมื่อปริมาณจองจาก OTA สูงจนต้องการซิงก์ราคาและปิดขายห้องภายในไม่กี่วินาที |
| **5** | **Server-Sent Events (SSE) / WebSocket สำหรับกระดานแม่บ้านและหน้าแรก** | หน้าแม่บ้านอัปเดตอัตโนมัติทุก 12 วินาทีพร้อมเสียงเตือนและตัวเลขแจ้งเตือนบนเมนู | Polling ทุก 12 วินาทีเสถียร เรียบง่าย และรับโหลดโรงแรม 30 ห้องได้สบาย · หากขยายเป็นหลายสาขาหรือหลายร้อยห้องจะอัปเกรดเป็น SSE/WebSocket เพื่อ push ทันทีในหลักมิลลิวินาที |
| **6** | **Automated Browser E2E (Playwright CI) + ระบบสำรองข้อมูลอัตโนมัติรายวัน** | มีชุดทดสอบ 45 unit/DB/service tests + 6 HTTP/SSR suites และรองรับ Docker PostgreSQL แล้ว | จะเพิ่ม Playwright ทดสอบ flow บนเบราว์เซอร์จริง (ทั้งเดสก์ท็อปและมือถือ) ผูกกับ GitHub Actions CI และตั้ง cron สำรองไฟล์ฐานข้อมูลขึ้น Cloud Storage รายวัน |
| **7** | **ประวัติแขกประจำ (Guest CRM), ราคาตามฤดูกาล, และการจองกรุ๊ปหลายห้อง** | แก้ราคาต่อคืนรายใบจองได้ และใส่หมายเหตุเชื่อมห้องได้ | เก็บไว้เป็นเฟส 2 เพื่อไม่ให้หน้าจอรับจองซับซ้อนเกินจำเป็นในช่วงที่พนักงานเพิ่งย้ายจาก Excel |

### ข้อจำกัดที่รู้อยู่แล้ว (Known Limitations)
- **การจำกัดจำนวนครั้ง (login / จองตรง) เก็บในหน่วยความจำของเซิร์ฟเวอร์:** เหมาะกับเซิร์ฟเวอร์เดียวของโรงแรม ถ้ารันหลาย instance ต้องย้ายตัวนับไปเก็บในฐานข้อมูล (`lib/rate-limit.ts`) · หลัง reverse proxy ต้องส่ง `X-Forwarded-For` มาด้วย ไม่งั้นทุกคำขอนับเป็นเครื่องเดียวกัน
- **การทดสอบ PostgreSQL บนเครื่องนี้:** แพ็กเกจและสคีมา PostgreSQL (`pg`, `db/schema.postgres.sql`, `docker-compose.yml`) ผ่านการทดสอบผ่าน Mock Pool ใน `tests/db.test.ts` (รวม `FOR UPDATE`, `ROLLBACK`, `BOOKING_OVERLAP`) หากนำขึ้น Production แนะนำให้รัน smoke test กับ PostgreSQL จริงผ่าน `docker compose up -d` อีกครั้ง
- **คำเตือน `ExperimentalWarning: SQLite`:** `node:sqlite` ใน Node 22+ ยังมีป้าย experimental (ใช้งานจริงได้ปกติและในสคริปต์เทสต์/seed ปิดคำเตือนไว้ด้วย `--no-warnings`)
- **จำนวนผู้เข้าพักสูงสุด:** ปัจจุบันจำกัดกลางที่ 1–10 คน/การจอง ยังไม่ได้แยกเพดานจำนวนคนตามประเภทห้อง (รอคำตอบยืนยันจากผู้จัดการตาม `PRODUCT.md` §6)

---

## 4. คู่มือหน้าจอทั้งหมดและ REST API Reference

### หน้าจอทั้งหมด (Responsive รองรับเดสก์ท็อป แท็บเล็ต และมือถือ)

| เมนู / เส้นทาง | สิทธิ์ | หน้าที่ |
|---|---|---|
| หน้าแรก (`/`) | ต้อนรับ, ผู้จัดการ | แขกเข้า/ออกวันนี้ ปุ่มเช็คอิน/เช็คเอาท์คลิกเดียว ห้องว่างคืนนี้ |
| ผังห้อง (`/calendar`) | ต้อนรับ, ผู้จัดการ | 30 ห้อง × **14 วัน หรือ 30 วัน** กรองตามประเภท คลิกช่องว่างเพื่อจอง |
| ค้นหาห้องว่าง (`/search`) | ต้อนรับ, ผู้จัดการ | ค้นหาตามช่วงวันที่ (+ประเภท) พร้อมยอดรวม → จองต่อได้ทันที |
| รายการจอง (`/bookings`) | ต้อนรับ, ผู้จัดการ | ค้นหา/กรอง ดูรายละเอียด + **ประวัติรายการนี้** แก้ไข ยกเลิก เปลี่ยนสถานะ ออกใบเสร็จ |
| แม่บ้าน (`/housekeeping`) | แม่บ้าน, ต้อนรับ, ผู้จัดการ | อัปเดตเรียลไทม์ทุก 12 วิ + เสียงเตือนห้องเช็คเอาท์ใหม่ + เวลาทำความสะอาดเฉลี่ย (Turnaround) |
| ใบเสร็จ (`/receipts`) | ต้อนรับ, ผู้จัดการ | ออกใบเสร็จรับเงิน (รันเลขที่อัตโนมัติ, แยก VAT 7%, พิมพ์/PDF, ดาวน์โหลด Excel `.csv`) |
| รายงาน (`/reports`) | ผู้จัดการ | Occupancy, รายได้จริง/ล่วงหน้า, ADR, RevPAR, แยกประเภทห้อง/ช่องทาง, Turnaround, ย้อนหลัง 6 เดือน, Export `.csv` |
| Agoda / Booking (`/channels`) | ต้อนรับ, ผู้จัดการ | ส่งออกปฏิทิน iCal (`.ics`) รายห้อง + ซิงก์การจอง OTA พร้อมบันทึก log ชนกัน |
| จัดการห้องพัก (`/rooms`) | ผู้จัดการ | เพิ่ม/แก้/ลบห้อง (เลขห้อง ประเภท ราคาต่อคืน) |
| ย้ายข้อมูลจาก Excel (`/import`) | ผู้จัดการ | นำเข้าไฟล์ `.xlsx`/`.csv` แบบ 2 ขั้นตอน (ตรวจแถวชนก่อนยืนยัน + โหลดรายงานแถวที่มีปัญหา) |
| ประวัติการแก้ไข (`/audit`) | ผู้จัดการ | ตรวจสอบย้อนหลังว่าใครสร้าง/แก้/ย้ายห้อง/ยกเลิก/ออกใบเสร็จ/นำเข้าเมื่อไร |
| หน้าจองตรง (`/book`) | สาธารณะ (ลูกค้า) | หน้าจองตรงบนเว็บโรงแรม แยกจากระบบพนักงาน ชำระวันเช็คอิน |

### REST API Reference
ทุก JSON response ใช้รูปแบบเดียวกัน: สำเร็จ → `{ "data": ... }` · ผิดพลาด → `{ "error": { "code", "message", "fields?" } }`

| Method | Path | สิทธิ์ | ใช้ทำอะไร |
|---|---|---|---|
| POST | `/api/auth/login` | สาธารณะ | เข้าสู่ระบบพนักงาน `{ username, password }` (ตั้งคุกกี้ `pms_session`) |
| POST / GET | `/api/auth/logout`, `/api/auth/me` | สาธารณะ | ออกจากระบบ / ตรวจสอบผู้ใช้ที่ล็อกอินอยู่ |
| GET / POST | `/api/rooms` | GET: ทุกคน · POST: ผู้จัดการ | รายการห้อง / เพิ่มห้อง `{ number, type, rate }` |
| GET / PATCH / DELETE | `/api/rooms/:id` | GET: ทุกคน · แก้/ลบ: ผู้จัดการ | ดู / แก้ / ลบห้อง (ลบได้เฉพาะห้องที่ไม่เคยมีการจอง) |
| POST | `/api/rooms/:id/status` | พนักงานทุกคน | เปลี่ยนสถานะแม่บ้าน `{ status: "clean" \| "dirty" \| "out_of_order" }` |
| GET | `/api/housekeeping/live` | พนักงานทุกคน | กระดานแม่บ้านเรียลไทม์ + Turnaround (`?summary=1` สำหรับตัวเลขบนแถบเมนู) |
| GET | `/api/rooms/available` | ต้อนรับ, ผู้จัดการ | ค้นหาห้องว่าง `?checkIn=&checkOut=&type=&excludeBookingId=` พร้อม `nights`, `total` |
| GET / POST | `/api/bookings` | ต้อนรับ, ผู้จัดการ | ดูรายการจอง (`?status=&q=&from=&to=`) / สร้างการจองใหม่ |
| GET / PATCH | `/api/bookings/:id` | ต้อนรับ, ผู้จัดการ | ดู / แก้ไขการจอง (ส่งเฉพาะช่องที่เปลี่ยน) |
| POST | `/api/bookings/:id/status` | ต้อนรับ, ผู้จัดการ | เปลี่ยนสถานะ `{ status: "checked_in" \| "checked_out" \| "cancelled" }` |
| GET | `/api/reports/monthly`, `.../export` | ผู้จัดการ | รายงานประจำเดือน `?month=YYYY-MM` / ดาวน์โหลด Excel `.csv` |
| GET / POST | `/api/receipts`, `/api/receipts/:id`, `/api/receipts/export` | ต้อนรับ, ผู้จัดการ | รายการใบเสร็จ / ออกใบเสร็จ / ดูรายฉบับ / ดาวน์โหลด Excel `.csv` |
| GET | `/api/ical/:token` | สาธารณะ (ต้องมีลิงก์) | ปฏิทิน iCal รายห้องสำหรับ Agoda / Booking.com — แสดงแค่ "Not available" ไม่มีข้อมูลแขก |
| GET | `/api/rooms/:id/ical` | ต้อนรับ, ผู้จัดการ | ดาวน์โหลดปฏิทินรายห้องแบบมีชื่อแขก (ใช้ภายใน) |
| POST | `/api/rooms/:id/ical-token` | ผู้จัดการ | สร้างลิงก์ปฏิทินใหม่ ลิงก์เดิมใช้ไม่ได้ทันที |
| POST | `/api/bookings/:id/verify` | ต้อนรับ, ผู้จัดการ | ทำเครื่องหมายว่าโทรยืนยันการจองผ่านเว็บแล้ว |
| POST | `/api/auth/password` | ผู้ที่ล็อกอิน | เปลี่ยนรหัสผ่านตัวเอง `{ currentPassword, newPassword }` |
| GET / POST | `/api/channels/logs`, `/api/channels/sync` | ต้อนรับ, ผู้จัดการ | ประวัติซิงก์ OTA / ซิงก์การจองหรือ iCal ผ่านระบบกันจองซ้อน |
| GET / POST | `/api/public/availability`, `/api/public/bookings` | สาธารณะ | ค้นหาประเภทห้องว่าง (30 ครั้ง/นาที) / จองตรงจากหน้าลูกค้า `/book` (3 ครั้ง/ชั่วโมง/เครื่อง, ตอบ 429 เมื่อเกิน) |
| POST / POST / GET | `/api/import/preview`, `/api/import/commit`, `/api/import/template` | ผู้จัดการ | ตรวจทานไฟล์ `.xlsx`/`.csv`, ยืนยันนำเข้า, และดาวน์โหลดไฟล์ตัวอย่าง |
| GET | `/api/audit` | ผู้จัดการ | ดูประวัติการแก้ไขทั้งระบบ (`?entityType=&entityId=&q=&limit=`) |

**รหัส Error มาตรฐาน:** `400 validation_error` (ระบุช่องใน `fields`) · `400 invalid_json` · `401 unauthorized` · `403 forbidden` · `404 not_found` · `409 booking_overlap` / `invalid_transition` / `room_occupied` / `booking_closed` / `guest_in_house` / `room_in_use` / `receipt_exists` / `no_room_available`

**ตัวอย่างการทดสอบ API และกันจองซ้อนด้วย `curl`:**
```bash
# 1) ล็อกอินเก็บคุกกี้เซสชัน
curl -c cookies.txt -X POST http://localhost:3000/api/auth/login -H "Content-Type: application/json" \
  -d '{"username": "frontdesk", "password": "1234"}'

# 2) จองห้อง 205 วันที่ 24–27 ธ.ค. 2026 (ได้ 201 Created พร้อม nights=3, total=5400)
curl -b cookies.txt -X POST http://localhost:3000/api/bookings -H "Content-Type: application/json" \
  -d '{"roomId": 23, "guestName": "สมชาย ใจดี", "contact": "081-234-5678", "guests": 2, "checkIn": "2026-12-24", "checkOut": "2026-12-27"}'

# 3) ลองจองซ้อนห้อง 205 วันที่ 26–28 ธ.ค. 2026 (ได้ 409 Conflict: booking_overlap)
curl -b cookies.txt -X POST http://localhost:3000/api/bookings -H "Content-Type: application/json" \
  -d '{"roomId": 23, "guestName": "แขกชนกัน", "guests": 2, "checkIn": "2026-12-26", "checkOut": "2026-12-28"}'
```
