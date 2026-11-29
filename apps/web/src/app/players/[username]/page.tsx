import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq, isNull } from "drizzle-orm";
import { getFormat } from "@tbld/rules";
import { GameForm, PlayShell } from "../../components/play/play-menu";
import { DeckPicker } from "../../components/play/play-client";
import { getDb } from "@/db";
import { deck, user } from "@/db/schema";
import { displayName, matchHistory } from "@/lib/play";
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
  const decks = await db.select({ id: deck.id, name: deck.name, format: deck.format }).from(deck)
    .where(and(eq(deck.ownerId, u.id), eq(deck.visibility, "public"), isNull(deck.deletedAt))).orderBy(deck.name);
  return (
    <>
      <h1>{u.name}</h1>
      <p className="muted">Joined {u.createdAt.toLocaleDateString("en-US", { dateStyle: "medium" })}</p>
      {me?.id !== u.id && (
        <details className="challenge-box">
          <summary className="button">Challenge</summary>
          <PlayShell signedIn={Boolean(me)} discord={Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET)} next={`/players/${u.username}`}>
            <DeckPicker />
            <GameForm invite={u.username!} />
          </PlayShell>
        </details>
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
      <h2>Public decks</h2>
      {decks.length ? <ul>{decks.map((d) => <li key={d.id}><Link href={`/decks/${d.id}`}>{d.name}</Link> <span className="muted">· {getFormat(d.format).name}</span></li>)}</ul> : <p className="muted">None.</p>}
    </>
  );
}
