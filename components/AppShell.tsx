"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, redirectToLoginIfSignedOut } from "@/lib/client";
import { STAFF_ROLE_LABEL, canRoleAccessPath, homePathForRole, type SessionUser } from "@/lib/logic";
import HotelCrest from "./HotelCrest";
import Icon, { type IconName } from "./Icon";
import NavLink from "./NavLink";

const NAV_GROUPS: { label: string; items: { href: string; label: string; icon: IconName }[] }[] = [
  {
    label: "งานหน้าเคาน์เตอร์",
    items: [
      { href: "/", label: "หน้าแรก", icon: "home" },
      { href: "/calendar", label: "ผังห้องพัก", icon: "calendar" },
      { href: "/search", label: "ค้นหาห้องว่าง", icon: "search" },
      { href: "/bookings", label: "รายการจอง", icon: "list" },
      { href: "/housekeeping", label: "งานแม่บ้าน", icon: "broom" },
    ],
  },
  {
    label: "การเงินและช่องทางขาย",
    items: [
      { href: "/receipts", label: "ใบเสร็จรับเงิน", icon: "receipt" },
      { href: "/reports", label: "รายงานรายได้", icon: "chart" },
      { href: "/channels", label: "Agoda / Booking", icon: "globe" },
    ],
  },
  {
    label: "ตั้งค่าและหน้าเว็บ",
    items: [
      { href: "/rooms", label: "จัดการห้องพัก", icon: "key" },
      { href: "/import", label: "ย้ายข้อมูลจาก Excel", icon: "upload" },
      { href: "/audit", label: "ประวัติการแก้ไข", icon: "shield" },
      { href: "/book", label: "หน้าจองสำหรับลูกค้า", icon: "store" },
    ],
  },
];

const MOBILE_TABS: { href: string; label: string; icon: IconName }[] = [
  { href: "/", label: "หน้าแรก", icon: "home" },
  { href: "/calendar", label: "ผังห้อง", icon: "calendar" },
  { href: "/bookings", label: "การจอง", icon: "list" },
  { href: "/housekeeping", label: "แม่บ้าน", icon: "broom" },
];

export default function AppShell({
  initialUser,
  children,
}: {
  initialUser: SessionUser | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(initialUser);
  const [dirtyCount, setDirtyCount] = useState(0);
  const [loggingOut, setLoggingOut] = useState(false);

  const isGuestPortal = pathname === "/book" || pathname.startsWith("/book/");
  // The change-password page uses the bare login layout (no menu: other pages are locked until it is done).
  const isLoginPage = pathname === "/login" || pathname === "/account/password";

  useEffect(() => {
    setUser(initialUser);
  }, [initialUser]);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (isGuestPortal || isLoginPage) return;
    let live = true;
    api<SessionUser | null>("GET", "/api/auth/me")
      .then((u) => {
        if (live) setUser(u);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [pathname, isGuestPortal, isLoginPage]);

  const fetchDirtySummary = useCallback(async () => {
    if (!user || isGuestPortal || isLoginPage) return;
    try {
      const res = await api<{ dirtyCount: number }>("GET", "/api/housekeeping/live?summary=1");
      setDirtyCount(res.dirtyCount);
    } catch (e) {
      // Signed out → go to login; anything else is transient, try again next tick.
      redirectToLoginIfSignedOut(e);
    }
  }, [user, isGuestPortal, isLoginPage]);

  useEffect(() => {
    if (!user || isGuestPortal || isLoginPage) return;
    void fetchDirtySummary();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void fetchDirtySummary();
    }, 20_000);
    const onCustom = () => void fetchDirtySummary();
    window.addEventListener("pms:hk-updated", onCustom);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pms:hk-updated", onCustom);
    };
  }, [user, isGuestPortal, isLoginPage, fetchDirtySummary]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  async function logout() {
    setLoggingOut(true);
    try {
      await api("POST", "/api/auth/logout");
      setUser(null);
      setDirtyCount(0);
      router.push("/login");
      router.refresh();
    } catch (e) {
      // Otherwise the button just comes back and staff may walk away thinking they are signed out.
      window.alert(`ออกจากระบบไม่สำเร็จ — ${e instanceof Error ? e.message : "กรุณาลองใหม่"}`);
    } finally {
      setLoggingOut(false);
    }
  }

  if (isLoginPage) {
    return (
      <div className="login-page-shell">
        <header className="hotel-banner hotel-banner-full no-print">
          <div className="hotel-banner-inner">
            <div className="hotel-banner-brand">
              <HotelCrest size={20} />
              <span className="hotel-banner-name">BUTIK HOTEL</span>
            </div>
            <span className="hotel-banner-tag">โรงแรมบูติก 30 ห้อง · ระบบจัดการห้องพัก</span>
          </div>
        </header>
        <div className="login-shell">{children}</div>
      </div>
    );
  }

  if (isGuestPortal) {
    return (
      <div className="guest-shell">
        <header className="guest-header no-print">
          <div className="guest-header-inner">
            <Link href="/book" className="guest-brand" style={{ textDecoration: "none" }}>
              <span className="hotel-banner-brand">
                <HotelCrest size={20} />
                <span>
                  <span className="hotel-banner-name">BUTIK HOTEL</span>
                  <small>จองห้องพักกับโรงแรมโดยตรง · ยืนยันห้องว่างทันที</small>
                </span>
              </span>
            </Link>
            <Link href={user ? homePathForRole(user.role) : "/login"} className="guest-staff-link">
              {user ? `กลับหน้าพนักงาน (${user.displayName}) →` : "เข้าสู่ระบบพนักงาน →"}
            </Link>
          </div>
        </header>
        <main className="guest-main">{children}</main>
      </div>
    );
  }

  const visibleGroups = NAV_GROUPS.map((g) => ({
    ...g,
    items: user ? g.items.filter((it) => canRoleAccessPath(user.role, it.href)) : g.items,
  })).filter((g) => g.items.length > 0);

  const visibleMobileTabs = user ? MOBILE_TABS.filter((t) => canRoleAccessPath(user.role, t.href)) : MOBILE_TABS;
  const canCreateBooking = !user || user.role !== "housekeeping";
  const brandHref = user ? homePathForRole(user.role) : "/";

  return (
    <div className="app-shell">
      {/* Mobile sticky top bar (hidden on desktop > 900px) */}
      <header className="mobile-bar no-print">
        <button
          type="button"
          className="mobile-menu-btn"
          aria-label="เปิดเมนูหลัก"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((v) => !v)}
        >
          <Icon name={menuOpen ? "close" : "menu"} size={22} />
        </button>
        <Link href={brandHref} className="mobile-brand" style={{ textDecoration: "none" }}>
          <HotelCrest size={17} />
          <span>BUTIK HOTEL</span>
        </Link>
        {canCreateBooking && (
          <Link href="/bookings/new" className="btn small mobile-cta">
            <Icon name="plus" size={16} /> จองห้องใหม่
          </Link>
        )}
      </header>

      {/* Backdrop for mobile drawer */}
      {menuOpen && (
        <div
          className="drawer-backdrop no-print"
          aria-hidden="true"
          onClick={() => setMenuOpen(false)}
        />
      )}

      {/* Desktop persistent sidebar / Mobile slide-over drawer */}
      <nav className={`sidebar ${menuOpen ? "open" : ""}`} aria-label="เมนูหลัก">
        <div className="sidebar-top">
          <Link href={brandHref} className="brand" style={{ textDecoration: "none" }}>
            <HotelCrest size={22} />
            <span>
              BUTIK HOTEL
              <small>{user ? STAFF_ROLE_LABEL[user.role] : "เคาน์เตอร์ต้อนรับ"}</small>
            </span>
          </Link>
          <button
            type="button"
            className="drawer-close-btn"
            aria-label="ปิดเมนู"
            onClick={() => setMenuOpen(false)}
          >
            <Icon name="close" size={20} />
          </button>
        </div>

        {visibleGroups.map((group) => (
          <div key={group.label} className="nav-group">
            <div className="nav-group-label">{group.label}</div>
            {group.items.map((n) => (
              <NavLink
                key={n.href}
                href={n.href}
                icon={n.icon}
                label={n.label}
                badge={n.href === "/housekeeping" ? dirtyCount : undefined}
              />
            ))}
          </div>
        ))}

        <div className="sidebar-bottom">
          {canCreateBooking && (
            <div className="new-booking">
              <Link href="/bookings/new" className="btn">
                <Icon name="plus" size={18} /> จองห้องใหม่
              </Link>
            </div>
          )}
          {user && (
            <div className="sidebar-user">
              <div className="sidebar-user-info">
                <b>{user.displayName}</b>
                <small>{STAFF_ROLE_LABEL[user.role]} · {user.username}</small>
              </div>
              <button
                type="button"
                className="sidebar-logout"
                onClick={() => void logout()}
                disabled={loggingOut}
                title="ออกจากระบบ"
                aria-label="ออกจากระบบ"
              >
                <Icon name="logout" size={17} />
              </button>
            </div>
          )}
        </div>
      </nav>

      <div className="app-content">
        <header className="hotel-banner no-print">
          <div className="hotel-banner-inner">
            <div className="hotel-banner-brand">
              <HotelCrest size={20} />
              <span className="hotel-banner-name">BUTIK HOTEL</span>
            </div>
            <div className="hotel-banner-meta">
              <span className="hotel-banner-tag">โรงแรมบูติก 30 ห้อง · ระบบจัดการห้องพัก</span>
            </div>
          </div>
        </header>
        <main>{children}</main>
      </div>

      {/* Mobile fixed bottom navigation bar (hidden on desktop > 900px) */}
      <nav
        className="mobile-bottom-nav no-print"
        aria-label="เมนูลัดมือถือ"
        style={{ gridTemplateColumns: `repeat(${visibleMobileTabs.length + 1}, 1fr)` }}
      >
        {visibleMobileTabs.map((t) => {
          const active = t.href === "/" ? pathname === "/" : pathname === t.href || pathname.startsWith(`${t.href}/`);
          const showBadge = t.href === "/housekeeping" && dirtyCount > 0;
          return (
            <Link key={t.href} href={t.href} className="mobile-tab" aria-current={active ? "page" : undefined}>
              <span className="mobile-tab-icon">
                <Icon name={t.icon} size={20} />
                {showBadge && <span className="mobile-tab-badge">{dirtyCount}</span>}
              </span>
              <span>{t.label}</span>
            </Link>
          );
        })}
        <button
          type="button"
          className={`mobile-tab ${menuOpen ? "active" : ""}`}
          onClick={() => setMenuOpen(true)}
          aria-label="เปิดเมนูทั้งหมด"
        >
          <Icon name="menu" size={20} />
          <span>เมนู</span>
        </button>
      </nav>
    </div>
  );
}
