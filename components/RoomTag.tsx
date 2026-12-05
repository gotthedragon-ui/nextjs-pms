// The brass key tag used for every room number (the theme's one signature element).
export default function RoomTag({ number, size, muted }: { number: string | number | undefined; size?: "lg"; muted?: boolean }) {
  if (number === undefined || number === "") return null;
  return (
    <span className={["room-tag", size === "lg" && "lg", muted && "muted-tag"].filter(Boolean).join(" ")} aria-label={`ห้อง ${number}`}>
      {number}
    </span>
  );
}
