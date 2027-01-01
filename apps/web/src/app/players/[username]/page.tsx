import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { getFormat } from "@tbld/rules";
import { Avatar } from "../../components/avatar";
import { loadDeckRowData } from "../../components/decks/row-data";
import { PlayButton, PlayShell } from "../../components/play/play-menu";
import { getDb } from "@/db";
import { deck, legacyUser, user } from "@/db/schema";
import { leagueStars } from "@/lib/decks";
import { monthLabel, playerRuns } from "@/lib/leagues";
import { displayName } from "@/lib/play";
import { PLAY_FORMATS } from "@/lib/play-config";
import { playerRatings } from "@/lib/ratings";
import { placeLabel } from "@/lib/tournament-config";
import { placings } from "@/lib/tournaments";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";
type Params = Promise<{ username: string }>;

async function load(username: string) {
  const db = getDb();
  const [u] = await db.select({ id: user.id, name: displayName, username: user.username, createdAt: user.createdAt }).from(user)
    .where(eq(user.username, decodeURIComponent(username).toLowerCase()));
  return u ?? null;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const u = await load((await params).username).catch(() => null);
  return { title: u?.name ?? "Player not found" };
}

const fmt = (d: Date) => d.toLocaleDateString("en-US", { dateStyle: "medium" });
const DECKS_SHOWN = 12;

function Medal({ low }: { low: number | null }) {
  return <span className={`pf-medal p${low && low <= 3 ? low : "n"}`}>{low ?? "–"}</span>;
}

export default async function PlayerPage({ params, searchParams }: { params: Params; searchParams: Promise<{ decks?: string }> }) {
  const u = await load((await params).username).catch(() => null);
  if (!u) notFound();
  const { decks: deckView } = await searchParams;
  const successful = deckView === "successful";
  const me = await currentUser();
  const db = getDb();
  const results = await placings(db, u.id).catch(() => []);
  const ratings = await playerRatings(db, u.id, PLAY_FORMATS).catch(() => []);
  const runs = (await playerRuns(db, u.id).catch(() => [])).filter((r) => r.status === "ended");
  const claimed = db.select({ id: legacyUser.id }).from(legacyUser).where(eq(legacyUser.claimedBy, u.id));
  // A deck someone piloted (an event's published list, or a league run's) is theirs, so the decks they own are the ones to show
  const mine = and(or(eq(deck.ownerId, u.id), inArray(deck.legacyOwnerId, claimed)), eq(deck.visibility, "public"), isNull(deck.deletedAt));
  const decks = await db.select({ id: deck.id, name: deck.name, stars: deck.stars, updatedAt: deck.updatedAt }).from(deck).where(mine)
    .orderBy(successful ? desc(deck.stars) : desc(deck.updatedAt), desc(deck.updatedAt)).limit(200);
  const shownDecks = (successful ? decks.filter((d) => d.stars > 0) : decks).slice(0, DECKS_SHOWN);
  const names = new Map((await db.select({ id: deck.id, name: deck.name }).from(deck).where(inArray(deck.id, [...new Set([...results.map((r) => r.deckId), ...runs.map((r) => r.deckId)].filter((x): x is string => Boolean(x)))].length ? [...new Set([...results.map((r) => r.deckId), ...runs.map((r) => r.deckId)].filter((x): x is string => Boolean(x)))] : [""]))).map((d) => [d.id, d.name]));
  const data = await loadDeckRowData([...shownDecks.map((d) => d.id), ...results.map((r) => r.deckId), ...runs.map((r) => r.deckId)].filter((x): x is string => Boolean(x))).catch(() => new Map());
  const elo = ratings.find((r) => r.rating !== null)?.rating ?? null;
  const stars = results.reduce((n, r) => n + (r.stars ?? 0), 0) + runs.reduce((n, r) => n + leagueStars(r.wins), 0);
  const trophies = runs.filter((r) => r.trophy).length;
  const byYear = new Map<number, typeof results>();
  for (const r of results) byYear.set(r.startsAt.getFullYear(), [...(byYear.get(r.startsAt.getFullYear()) ?? []), r]);
  const deckHref = (v: string) => `/players/${u.username}${v === "latest" ? "" : `?decks=${v}`}`;
  return (
    <>
      <div className="profile-head"><Avatar username={u.username} size={72} /><h1>{u.name}</h1></div>
      {me?.id !== u.id && (
        <PlayShell signedIn={Boolean(me)} discord={Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET)} next={`/players/${u.username}`}>
          <PlayButton spec={{ kind: "challenge", username: u.username!, name: u.name }}>Challenge</PlayButton>
        </PlayShell>
      )}
      <div className="pf-top">
      <div className="pf-stats">
        <div className="pf-stat"><b>{elo ?? "Unranked"}</b><span>Elo</span></div>
        <div className="pf-stat"><b><span className="stars">★</span> {stars}</b><span>Stars</span></div>
        <div className="pf-stat"><b>🏆 {trophies}</b><span>League trophies</span></div>
      </div>
      <div className="pf-side">
        <span className="muted">Joined {fmt(u.createdAt)}</span>
        <Link href={`/players/${u.username}/matches`} className="button secondary">Match history</Link>
      </div>
      </div>
      <h2>Decks</h2>
      <nav className="deck-tabs" aria-label="Decks shown">
        <Link href={deckHref("latest")} replace scroll={false} className={successful ? "" : "on"}>Latest</Link>
        <Link href={deckHref("successful")} replace scroll={false} className={successful ? "on" : ""}>Successful</Link>
      </nav>
      {shownDecks.length ? (
        <div className="pf-tiles">
          {shownDecks.map((d) => {
            const x = data.get(d.id);
            return (
              <Link key={d.id} href={`/decks/${d.id}`} className="pf-tile">
                {x?.art && /* eslint-disable-next-line @next/next/no-img-element */ <img src={x.art} alt="" loading="lazy" decoding="async" />}
                <span className="pf-tile-text"><b>{d.name}</b><small>{d.stars > 0 && <span className="stars">{"★".repeat(Math.min(d.stars, 5))} </span>}{fmt(d.updatedAt)}</small></span>
              </Link>
            );
          })}
        </div>
      ) : <p className="muted">{successful ? "No starred decks yet." : "None."}</p>}
      {results.length > 0 && (
        <details className="pf-section" open>
          <summary><h2>Tournament results</h2></summary>
          {[...byYear.entries()].map(([year, rows]) => (
            <div key={year}>
              <h3 className="pf-year">{year}</h3>
              {rows.map((r) => {
                const x = r.deckId ? data.get(r.deckId) : undefined;
                return (
                  <div key={r.tournamentId} className="pf-row">
                    {x?.art && r.deckId && <Link className="pf-row-art" href={`/decks/${r.deckId}`} aria-hidden="true" tabIndex={-1}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={x.art} alt="" loading="lazy" decoding="async" /></Link>}
                    <Medal low={r.placeLow} />
                    <div className="pf-row-text">
                      <div><Link href={`/tournaments/${r.tournamentId}`}>{r.name}</Link> <span className="pf-date">{fmt(r.startsAt)}</span></div>
                      <div className="pf-sub">
                        {placeLabel(r.placeLow, r.placeHigh)} of {r.players}
                        {r.stars ? <span className="stars"> {"★".repeat(Math.min(r.stars, 5))}</span> : null}
                        {r.deckId && names.get(r.deckId) && <> · <Link href={`/decks/${r.deckId}`}>{names.get(r.deckId)}</Link></>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </details>
      )}
      {runs.length > 0 && (
        <details className="pf-section" open>
          <summary><h2>League results</h2></summary>
          {runs.map((r) => {
            const x = data.get(r.deckId);
            return (
              <div key={r.id} className="pf-row">
                {x?.art && <Link className="pf-row-art" href={`/decks/${r.deckId}`} aria-hidden="true" tabIndex={-1}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={x.art} alt="" loading="lazy" decoding="async" /></Link>}
                <span className={`pf-medal ${r.trophy ? "p1" : "pn"}`}>{r.wins}–{r.losses}</span>
                <div className="pf-row-text">
                  <div><Link href={`/league/${r.month}`}>League · {monthLabel(r.month)}</Link></div>
                  <div className="pf-sub"><Link href={`/decks/${r.deckId}`}>{names.get(r.deckId) ?? r.deckName}</Link></div>
                </div>
              </div>
            );
          })}
        </details>
      )}
    </>
  );
}
