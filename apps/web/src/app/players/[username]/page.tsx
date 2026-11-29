import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq, isNull } from "drizzle-orm";
import { getFormat } from "@tbld/rules";
import { PlayButton, PlayShell } from "../../components/play/play-menu";
import { getDb } from "@/db";
import { deck, user } from "@/db/schema";
import { displayName, matchHistory } from "@/lib/play";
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

export default async function PlayerPage({ params }: { params: Params }) {
  const u = await load((await params).username).catch(() => null);
  if (!u) notFound();
  const me = await currentUser();
  const db = getDb();
  const history = await matchHistory(db, u.id);
  const results = await placings(db, u.id).catch(() => []);
  const decks = await db.select({ id: deck.id, name: deck.name, format: deck.format }).from(deck)
    .where(and(eq(deck.ownerId, u.id), eq(deck.visibility, "public"), isNull(deck.deletedAt))).orderBy(deck.name);
  return (
    <>
      <h1>{u.name}</h1>
      <p className="muted">Joined {u.createdAt.toLocaleDateString("en-US", { dateStyle: "medium" })}</p>
      {me?.id !== u.id && (
        <PlayShell signedIn={Boolean(me)} discord={Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET)} next={`/players/${u.username}`}>
          <PlayButton spec={{ kind: "challenge", username: u.username!, name: u.name }}>Challenge</PlayButton>
        </PlayShell>
      )}
      <h2>Matches</h2>
      {history.length ? (
        <table className="deck-table">
          <tbody>
            {history.map((h) => (
              <tr key={h.id}>
                <td className="muted">{h.createdAt.toLocaleDateString("en-US", { dateStyle: "medium" })}</td>
                <td>vs {h.opponentUsername ? <Link href={`/players/${h.opponentUsername}`}>{h.opponent}</Link> : h.opponent}</td>
                <td>{getFormat(h.format).name} · Bo{h.bestOf}</td>
                <td>
                  <Link href={`/matches/${h.id}`}>
                    {h.status === "finished" ? `${h.result === "win" ? "Won" : h.result === "loss" ? "Lost" : "Draw"} ${h.gamesWon}–${h.opponentGames}`
                      : h.status === "aborted" ? "No result" : "In progress"}
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="muted">No matches yet.</p>}
      {results.length > 0 && (
        <>
          <h2>Tournaments</h2>
          <table className="deck-table">
            <tbody>
              {results.map((r) => (
                <tr key={r.tournamentId}>
                  <td className="stars-cell">{r.stars ? <span title={`${r.stars} stars`}>{"★".repeat(Math.min(r.stars, 5))}</span> : null}</td>
                  <td><Link href={`/tournaments/${r.tournamentId}`}>{r.name}</Link></td>
                  <td>{placeLabel(r.placeLow, r.placeHigh)} of {r.players}</td>
                  <td className="muted">{r.startsAt.toLocaleDateString("en-US", { dateStyle: "medium" })}</td>
                  <td>{r.deckId && <Link href={`/decks/${r.deckId}`}>Deck</Link>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <h2>Public decks</h2>
      {decks.length ? <ul>{decks.map((d) => <li key={d.id}><Link href={`/decks/${d.id}`}>{d.name}</Link> <span className="muted">· {getFormat(d.format).name}</span></li>)}</ul> : <p className="muted">None.</p>}
    </>
  );
}
