"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const ITEMS = [
  { href: "/tournaments", label: "Tournaments", about: "Past and upcoming events" },
  { href: "/league", label: "League Results", about: "Standings and finished runs by month" },
  { href: "/ladder", label: "Ranked Ladder", about: "Ranked game stats" },
];

/** The header's Results tab: a button that opens a menu of the three results pages. The menu is positioned from the button so the phone's swipeable tab row can't clip it. */
export function ResultsMenu() {
  const path = usePathname();
  const on = ITEMS.some((i) => path === i.href || path.startsWith(i.href + "/"));
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const r = btn.current!.getBoundingClientRect();
    setPos({ top: r.bottom, left: r.left });
    const down = (e: Event) => { const t = e.target as Node; if (!menu.current?.contains(t) && !btn.current?.contains(t)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); btn.current?.focus(); } };
    const close = () => setOpen(false);
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    window.addEventListener("resize", close);
    return () => { document.removeEventListener("pointerdown", down); document.removeEventListener("keydown", key); window.removeEventListener("resize", close); };
  }, [open]);
  return (
    <>
      <button ref={btn} type="button" className={`nav-menu-btn${on ? " nav-active" : ""}`} aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(!open)}>
        Results <span aria-hidden className="nav-caret">▾</span>
      </button>
      {open && createPortal(
        <div ref={menu} className="nav-menu" style={{ top: pos.top, left: pos.left }}>
          {ITEMS.map((i) => (
            <Link key={i.href} href={i.href} className={path === i.href || path.startsWith(i.href + "/") ? "nav-active" : undefined}>
              <b>{i.label}</b>
              <span>{i.about}</span>
            </Link>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}
