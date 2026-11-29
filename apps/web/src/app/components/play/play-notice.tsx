"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { authClient } from "@/lib/auth-client";
import { QUEUES } from "@/lib/play-config";
import { ALERT_KEY, usePlayState } from "./play-client";

/**
 * For signed-in users on every page: keeps them online, tells them about a ready match or a
 * challenge (except on the play menu and match pages), and sends opted-in queue alerts.
 */
export function PlayNotice() {
  const { data } = authClient.useSession();
  const signedIn = Boolean(data?.user);
  const s = usePlayState(null, signedIn);
  const path = usePathname();
  const seen = useRef<Record<string, number> | null>(null);

  useEffect(() => {
    if (!s?.me) return;
    const before = seen.current;
    seen.current = Object.fromEntries(Object.entries(s.queues).map(([id, q]) => [id, q.waiting]));
    if (!before || s.me.queue || s.me.match) return;
    let on = false;
    try { on = localStorage.getItem(ALERT_KEY) === "1" && Notification.permission === "granted"; } catch {}
    if (!on) return;
    for (const q of QUEUES) {
      if ((s.queues[q.id]?.waiting ?? 0) > (before[q.id] ?? 0)) new Notification(`Someone is looking for a ${q.label.toLowerCase()} game`, { body: "Play from the play menu.", tag: q.id });
    }
  }, [s]);

  if (!signedIn || !s?.me || path === "/play" || path.startsWith("/matches/")) return null;
  const challenges = s.games.filter((g) => g.invitedId === s.me!.id);
  if (!s.me.match && !challenges.length) return null;
  return (
    <div className="play-notice">
      {s.me.match ? (
        <>Your match against <b>{s.me.match.opponent}</b> is {s.me.match.status === "playing" ? "in progress" : "ready"}. <a className="button" href={`/matches/${s.me.match.id}/play`}>Go to match</a></>
      ) : (
        <><b>{challenges[0]!.host}</b> challenges you{challenges.length > 1 && ` (and ${challenges.length - 1} more)`}. <Link className="button" href="/play">View</Link></>
      )}
    </div>
  );
}
