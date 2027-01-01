"use client";
import { useEffect, useState } from "react";

/** A time in the viewer's own time zone ("Sat, Nov 29, 6:00 PM"); the server renders it in UTC first. */
export function LocalTime({ iso, long = false }: { iso: string; long?: boolean }) {
  const d = new Date(iso);
  const fmt = (tz?: string) => d.toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", ...(long ? { year: "numeric" } : {}), hour: "numeric", minute: "2-digit", timeZone: tz });
  const [text, setText] = useState(() => fmt("UTC") + " UTC");
  useEffect(() => setText(fmt()), [iso]); // eslint-disable-line react-hooks/exhaustive-deps
  return <time dateTime={iso} suppressHydrationWarning>{text}</time>;
}

/** Re-renders every `ms` with the current time. */
export function useNow(ms = 20_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** The day a tournament starts as a tile (weekday, day, month) in the viewer's own time zone; the server renders it in UTC first. */
export function LocalDateTile({ iso }: { iso: string }) {
  const d = new Date(iso);
  const parts = (tz?: string) => ({
    dow: d.toLocaleString("en-US", { weekday: "short", timeZone: tz }).toUpperCase(),
    day: d.toLocaleString("en-US", { day: "numeric", timeZone: tz }),
    mon: d.toLocaleString("en-US", { month: "short", timeZone: tz }).toUpperCase(),
    time: d.toLocaleString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz }),
  });
  const [p, setP] = useState(() => parts("UTC"));
  useEffect(() => setP(parts()), [iso]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <time className="date-tile" dateTime={iso} suppressHydrationWarning>
      <span>{p.dow}</span><b>{p.day}</b><span>{p.mon}</span><small>{p.time}</small>
    </time>
  );
}
