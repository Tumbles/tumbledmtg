"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { authClient } from "@/lib/auth-client";
import { QUEUES } from "@/lib/play-config";
import { CHECK_IN_MS } from "@/lib/tournament-config";
import { useNow } from "../tournaments/local-time";
import { TournamentButton } from "../tournaments/tournament-buttons";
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
      if (q.source === "league" && !s.me.leagueRun) continue; // league alerts are for players with a run in progress
      if ((s.queues[q.id]?.waiting ?? 0) > (before[q.id] ?? 0)) new Notification(`Someone is looking for a ${q.label.toLowerCase()} game`, { body: "Play from the play menu.", tag: q.id });
    }
  }, [s]);

  const now = useNow(15_000);
  if (!signedIn || !s?.me || path === "/play" || path.startsWith("/matches/")) return null;
  const challenges = s.games.filter((g) => g.invitedId === s.me!.id);
  // Tournaments the player is in that need them: check-in is open, or the start vote
  const tournament = s.me.match ? null : s.tournaments.find((t) => t.me?.registered && !t.me.matchId && path !== `/tournaments/${t.id}`
    && ((t.status === "upcoming" && !t.me.checkedIn && now >= Date.parse(t.startsAt) - CHECK_IN_MS) || (t.status === "waiting" && !t.me.checkedIn) || (t.status === "waiting" && t.me.checkedIn && !t.me.voted)));
  if (!s.me.match && !challenges.length && !tournament) return null;
  return (
    <div className="play-notice">
      {tournament ? (
        <>
          {tournament.status === "upcoming" || !tournament.me!.checkedIn ? <><b>{tournament.name}</b>: check-in is open.</> : <><b>{tournament.name}</b> is waiting for players who haven&apos;t checked in.</>}
          <TournamentButton id={tournament.id} status={tournament.status} startsAt={tournament.startsAt} me={tournament.me} signedIn />
          <Link className="small" href={`/tournaments/${tournament.id}`}>Open</Link>
        </>
      ) : s.me.match ? (
        <>Your match against <b>{s.me.match.opponent}</b> is {s.me.match.status === "playing" ? "in progress" : "ready"}. <a className="button" href={`/matches/${s.me.match.id}/play`}>Go to match</a></>
      ) : (
        <><b>{challenges[0]!.host}</b> challenges you{challenges.length > 1 && ` (and ${challenges.length - 1} more)`}. <Link className="button" href="/play">View</Link></>
      )}
    </div>
  );
}
