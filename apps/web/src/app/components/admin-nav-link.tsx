"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/** The header's Admin tab. It is only rendered for admins (the layout decides that on the server); this just highlights it on /admin pages and, on a phone's swipeable tab row, scrolls it into view when it is the current page. */
export function AdminNavLink() {
  const path = usePathname();
  const on = path === "/admin" || path.startsWith("/admin/");
  const ref = useRef<HTMLAnchorElement>(null);
  useEffect(() => { if (on) ref.current?.scrollIntoView({ inline: "nearest", block: "nearest" }); }, [on]);
  return <Link ref={ref} href="/admin" className={on ? "nav-active" : undefined} aria-current={on ? "page" : undefined}>Admin</Link>;
}
