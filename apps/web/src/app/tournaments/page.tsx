import type { Metadata } from "next";
import Link from "next/link";
import { PlayerLink } from "../components/avatar";
import { artUrl } from "@/lib/art";
import { loadDeckArts } from "../components/tournaments/deck-preview";
import { LocalDateTile, LocalTime } from "../components/tournaments/local-time";
import { getDb } from "@/db";
import type { TierEntry } from "@/lib/deck-art";
import { listKeystone } from "@/lib/keystone";
import { currentUser } from "@/lib/session";
import { STATUS_LABELS, STRUCTURE_LABELS } from "@/lib/tournament-config";
import { isAdmin, isOrganiser, schedule, type ScheduleRow } from "@/lib/tournaments";

export const metadata: Metadata = { title: "Tournaments" };
export const dynamic = "force-dynamic";

/** "TumbledMTG Weekly 2022-04-08" reads as "Weekly 2022-04-08" in a list of TumbledMTG tournaments. */
const short = (name: string) => name.replace(/^TumbledMTG\s+/, "");

function Upcoming({ r }: { r: ScheduleRow }) {
  const soon = r.status === "upcoming" || r.status === "waiting";
  return (
    <div className="tl-up">
      <LocalDateTile iso={r.startsAt.toISOString()} />
      <div className="tl-up-text">
        <Link className="tl-up-name" href={`/tournaments/${r.id}`}>{r.name}</Link>
        <div className="muted small">{STRUCTURE_LABELS[r.structure] ?? r.structure}{soon ? "" : ` · ${STATUS_LABELS[r.status]}`}</div>
        <div className="muted small">{r.players} registered</div>
      </div>
      <Link className="button tl-up-btn" href={`/tournaments/${r.id}`}>{soon ? "Register" : "Watch"}</Link>
    </div>
  );
}

function Past({ r, art }: { r: ScheduleRow; art: string | null }) {
  return (
    <div className={`tl-row${art ? " has-art" : ""}`}>
      <Link className="tl-name" href={`/tournaments/${r.id}`}>{short(r.name)}</Link>
      <span className="tl-players muted">{r.players} {r.players === 1 ? "player" : "players"}</span>
      <span className="tl-winner">
        {r.winner && <span className="tl-who"><PlayerLink username={r.winnerUsername} name={r.winner} plain /></span>}
        {r.winnerStars ? <span className="stars" title={`${r.winnerStars} stars`}>{"★".repeat(Math.min(r.winnerStars, 5))}</span> : null}
      </span>
      <span className="tl-date"><LocalTime iso={r.startsAt.toISOString()} long /></span>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {art && r.winnerDeckId && <Link className="tl-art" href={`/decks/${r.winnerDeckId}`} aria-label={r.winnerDeckName ? `Winning deck: ${r.winnerDeckName}` : "Winning deck"}><img src={art} alt="" width={640} height={260} loading="lazy" decoding="async" /></Link>}
    </div>
  );
}

export default async function TournamentsPage() {
  const me = await currentUser();
  const db = getDb();
  const { live, past } = await schedule(db).catch(() => ({ live: [] as ScheduleRow[], past: [] as ScheduleRow[] }));
  const organiser = await isOrganiser(db, me?.id).catch(() => false);
  const admin = await isAdmin(db, me?.id).catch(() => false);
  const done = past.filter((r) => r.status !== "cancelled");
  const cancelled = past.filter((r) => r.status === "cancelled");
  const keystone = await listKeystone(db).catch(() => [] as TierEntry[]);
  const arts = await loadDeckArts(done.flatMap((r) => (r.winnerDeckId ? [r.winnerDeckId] : [])), keystone).catch(() => new Map<string, string>());
  const years = [...new Set(done.map((r) => r.startsAt.getUTCFullYear()))];
  return (
    <>
      <div className="play-head">
        <h1>Tournaments</h1>
        <span className="spacer" />
        {organiser && <Link className="button" href="/tournaments/organise">Organise</Link>}
        {admin && <Link className="button secondary" href="/admin">Admin</Link>}
      </div>
      <h2>Upcoming and running</h2>
      {live.length ? <div className="tl-ups">{live.map((r) => <Upcoming key={r.id} r={r} />)}</div> : <p className="muted">Nothing scheduled right now.</p>}
      <h2>Past tournaments</h2>
      {done.length ? years.map((y) => (
        <section key={y}>
          <h3 className="tl-year">{y}</h3>
          <div className="tl-rows">{done.filter((r) => r.startsAt.getUTCFullYear() === y).map((r) => <Past key={r.id} r={r} art={r.winnerDeckId ? artUrl(arts.get(r.winnerDeckId), "row") : null} />)}</div>
        </section>
      )) : <p className="muted">None yet.</p>}
      {cancelled.length > 0 && (
        <details className="tl-cancelled">
          <summary className="muted small">{cancelled.length} cancelled {cancelled.length === 1 ? "tournament" : "tournaments"}</summary>
          <ul className="small">{cancelled.map((r) => <li key={r.id}><Link href={`/tournaments/${r.id}`}>{short(r.name)}</Link> <span className="muted"><LocalTime iso={r.startsAt.toISOString()} long /></span></li>)}</ul>
        </details>
      )}
    </>
  );
}
