"use client";

import { useEffect, useState, type ReactNode } from "react";

/** A section whose header toggles its content; the collapsed state is remembered in localStorage under `storageKey`. */
export function CollapsibleSection({ title, storageKey, children }: { title: string; storageKey: string; children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      // Restoring after mount keeps the server-rendered markup (expanded) and the first client render identical.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (localStorage.getItem(storageKey) === "1") setCollapsed(true);
    } catch {}
  }, [storageKey]);

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(storageKey, next ? "1" : "0");
    } catch {}
  }

  return (
    <>
      <h2>
        <button type="button" onClick={toggle} aria-expanded={!collapsed} style={{ all: "unset", cursor: "pointer" }}>
          <span aria-hidden="true">{collapsed ? "▸" : "▾"}</span> {title}
        </button>
      </h2>
      {!collapsed && children}
    </>
  );
}
