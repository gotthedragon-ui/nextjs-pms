// Result of the last action, shown right under the page's h1 (hotel-pms-design §5).
const MESSAGES: Record<string, string> = {
  saved: "บันทึกการจองแล้ว",
  verified: "ยืนยันการจองผ่านเว็บแล้ว",
  checked_in: "เช็คอินแล้ว",
  checked_out: "เช็คเอาท์แล้ว — ห้องถูกส่งไปที่หน้าแม่บ้าน",
  cancelled: "ยกเลิกการจองแล้ว",
  cleaned: "ทำความสะอาดเสร็จแล้ว — ห้องพร้อมเช็คอิน",
  room_dirty: "แจ้งให้ทำความสะอาดแล้ว",
  room_ooo: "ปิดซ่อมแล้ว",
  room_saved: "บันทึกข้อมูลห้องแล้ว",
  room_added: "เพิ่มห้องแล้ว",
  room_deleted: "ลบห้องแล้ว",
  receipt_issued: "ออกใบเสร็จเรียบร้อยแล้ว",
  receipt_voided: "ยกเลิกใบเสร็จแล้ว — ออกใบใหม่หรือยกเลิกการจองได้จากหน้ารายละเอียดการจอง",
};

const ERRORS: Record<string, string> = {
  forbidden: "บัญชีของคุณไม่มีสิทธิ์เข้าถึงหน้าที่เลือก (เปลี่ยนเป็นบัญชีผู้จัดการหากต้องการดูรายงานหรือตั้งค่าห้อง)",
};

/** Same rule as a room number in parseRoomInput. */
const ROOM_NUMBER = /^[0-9A-Za-z-]{1,10}$/;

/**
 * Only fixed messages are shown. The URL is not trusted text: someone could send staff a link such as
 * /?error=ระบบขัดข้อง โทร 08x… and it would appear as an official red alert.
 */
export default function Flash({ error, msg, room }: { error?: string; msg?: string; room?: string }) {
  if (error) {
    const text = Object.hasOwn(ERRORS, error) ? ERRORS[error] : null;
    return text ? <div className="alert error" role="alert">{text}</div> : null;
  }
  if (msg && Object.hasOwn(MESSAGES, msg)) {
    const safeRoom = room && ROOM_NUMBER.test(room) ? room : "";
    return (
      <div className="alert ok" role="status">
        {safeRoom ? `ห้อง ${safeRoom}: ` : ""}
        {MESSAGES[msg]}
      </div>
    );
  }
  return null;
}
