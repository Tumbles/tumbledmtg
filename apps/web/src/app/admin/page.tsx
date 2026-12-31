import { PlayerLink } from "../components/avatar";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RoleForm } from "../components/admin-roles";
import { BotLoopPanel } from "../components/admin-bot-loop";
import { StarsForm } from "../components/admin-stars";
import { getDb } from "@/db";
import { currentBotLoop, lastBotLoopEnd } from "@/lib/bot-loop";
import { botDeckLadder } from "@/lib/bot-ratings";
import { PLAY_FORMATS } from "@/lib/play-config";
import { searchUsers } from "@/lib/admin";
import { currentUser } from "@/lib/session";
import { isAdmin, listStaff } from "@/lib/tournaments";
import { isTraitOwner } from "@/lib/traits/server";

export const metadata: Metadata = { title: "Admin" };
export const dynamic = "force-dynamic";

const roleOf = (r: string | null) => ((r ?? "").includes("admin") ? "admin" : (r ?? "").includes("organiser") ? "organiser" : "");

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const me = await currentUser();
  const db = getDb();
  if (!(await isAdmin(db, me?.id).catch(() => false))) notFound();
  const q = ((await searchParams).q ?? "").slice(0, 100);
  const [staff, found, loop, lastEnd, botRatings] = await Promise.all([listStaff(db), searchUsers(db, q), currentBotLoop(db), lastBotLoopEnd(db), botDeckLadder(db, PLAY_FORMATS[0])]);
  return (
    <>
      <h1>Admin</h1>
      <p><Link href="/tournaments/organise">Organise tournaments</Link> · <Link href="/admin/bugs">Bug reports</Link>{await isTraitOwner(db, me?.id) && <> · <Link href="/admin/traits">Trait comparisons</Link></>}</p>

      <h2>Organisers and admins</h2>
      <table className="deck-table">
        <tbody>
          {staff.map((s) => (
            <tr key={s.username}>
              <td><PlayerLink username={s.username} name={s.name || s.username || ""} /></td>
              <td><RoleForm username={s.username!} role={roleOf(s.role) || "organiser"} /></td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Find a player</h2>
      <form method="get" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <input name="q" defaultValue={q} placeholder="Username, name or email" aria-label="Search players" style={{ minWidth: 260 }} />
        <button type="submit">Search</button>
        {q && <Link href="/admin" className="button">Clear</Link>}
      </form>
      <table className="deck-table">
        <thead><tr><th>Player</th><th>Email</th><th>Joined</th><th>Role</th></tr></thead>
        <tbody>
          {found.map((u) => (
            <tr key={u.username}>
              <td><PlayerLink username={u.username} name={u.name} /></td>
              <td className="muted">{u.email}</td>
              <td className="muted">{u.joined.toISOString().slice(0, 10)}</td>
              <td><RoleForm username={u.username} role={roleOf(u.role)} /></td>
            </tr>
          ))}
          {!found.length && <tr><td colSpan={4} className="muted">No players found.</td></tr>}
        </tbody>
      </table>
      {!q && <p className="muted small">Showing the newest players. Search to find others.</p>}

      <div className="panel" style={{ maxWidth: 720, marginTop: 16 }}>
        <h2>TumbleBot vs TumbleBot</h2>
        <p className="muted small">Plays over and over, one game after another in one match, so you stay in it while watching. It runs until you stop it, and each game counts in the player one / player two statistics. TumbleBot pauses as a person would be (0.4 / 0.3 / 0.2 seconds) in these games only. Anyone can watch it from the Play page.</p>
        <BotLoopPanel running={loop && { id: loop.id, decks: loop.decks, games: loop.games, wins: loop.wins }} endedForUpdate={!loop && !!lastEnd?.forUpdate} />
        <h3>TumbleBot&apos;s deck ratings</h3>
        <p className="muted small">Each deck is rated like a player of its own, game by game from this match and result by result from tournaments between TumbleBots. A deck with no game is at the starting 800.</p>
        <table className="deck-table">
          <thead><tr><th>Deck</th><th>Rating</th><th>Won–lost–drawn</th></tr></thead>
          <tbody>
            {botRatings.map((d) => (
              <tr key={d.deckId}>
                <td><Link href={`/decks/${d.deckId}`}>{d.name}</Link>{!d.onList && <span className="muted small"> (off the list)</span>}</td>
                <td>{d.rating}</td>
                <td className="muted">{d.wins}–{d.losses}–{d.draws}</td>
              </tr>
            ))}
            {!botRatings.length && <tr><td colSpan={3} className="muted">No decks on the list.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="panel" style={{ maxWidth: 720, marginTop: 16 }}>
        <h2>Deck stars</h2>
        <p className="muted small">Paste a deck link to set its stars by hand. A later tournament result for that deck can recalculate them.</p>
        <StarsForm />
      </div>
    </>
  );
}
