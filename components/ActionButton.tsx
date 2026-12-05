"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { api, withFlash } from "@/lib/client";

interface Props {
  url: string;
  method?: string;
  body?: unknown;
  children: React.ReactNode;
  className?: string;
  title?: string;
  /** Asks before sending (for cancel and other changes that cannot be undone). */
  confirm?: string;
  /** Flash message key shown after success (see components/Flash.tsx). */
  flash?: string;
  room?: string;
  /** Where to go after success; defaults to the current page. */
  goTo?: string;
}

/** A button that calls the REST API, shows the error next to itself, and refreshes the page. */
export default function ActionButton({ url, method = "POST", body, children, className = "btn", title, confirm, flash, room, goTo }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const searchKey = search.toString();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setError("");
  }, [searchKey, url, className]);

  async function run() {
    if (confirm && !window.confirm(confirm)) return;
    setPending(true);
    setError("");
    try {
      await api(method, url, body);
      window.dispatchEvent(new Event("pms:hk-updated"));
      const qs = search.toString();
      const here = qs ? `${pathname}?${qs}` : pathname;
      router.push(flash ? withFlash(goTo ?? here, flash, room) : goTo ?? here);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "เกิดข้อผิดพลาด");
    } finally {
      setPending(false);
    }
  }

  return (
    <span className="action">
      <button type="button" className={className} onClick={run} disabled={pending} title={title}>
        {pending ? "กำลังบันทึก…" : children}
      </button>
      {error && <span className="action-error" role="alert">{error}</span>}
    </span>
  );
}
