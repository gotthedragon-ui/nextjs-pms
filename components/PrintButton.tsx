"use client";

export default function PrintButton({ label = "พิมพ์" }: { label?: string }) {
  return (
    <button type="button" className="btn small no-print" onClick={() => window.print()}>
      {label}
    </button>
  );
}
