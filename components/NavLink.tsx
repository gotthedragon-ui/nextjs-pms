"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import Icon, { type IconName } from "./Icon";

/** Sidebar item that marks itself as the current page (aria-current drives the styling). */
export default function NavLink({
  href,
  icon,
  label,
  badge,
}: {
  href: string;
  icon: IconName;
  label: string;
  badge?: number;
}) {
  const path = usePathname();
  const active = href === "/" ? path === "/" : path === href || path.startsWith(href + "/");
  return (
    <Link href={href} className="nav-item" aria-current={active ? "page" : undefined} title={label}>
      <Icon name={icon} />
      <span>{label}</span>
      {badge !== undefined && badge > 0 && (
        <span className="nav-badge" aria-label={`รอทำความสะอาด ${badge} ห้อง`}>
          {badge}
        </span>
      )}
    </Link>
  );
}
