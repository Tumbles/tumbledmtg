import type { Metadata } from "next";
import Link from "next/link";
import { FORMATS, getFormat } from "@tbld/rules";
import { search } from "@tbld/search";
import { LocalDecks } from "../components/decks/local-decks";
import { getDb } from "@/db";
import { getPool } from "@/lib/cards";
import { listMyDecks, listPublicDecks, type DeckSummary } from "@/lib/decks";
import { currentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Decks" };

function DeckTable({ decks, showOwner }: { decks: DeckSummary[]; showOwner: boolean }) {
  return (
    <table className="deck-table">
      <tbody>
        {decks.map((d) => (
          <tr key={d.id}>
            <td><Link href={`/decks/${d.id}`}>{d.name}</Link></td>
            <td className="muted">{getFormat(d.format).name}</td>
            {showOwner ? <td className="muted">{d.owner}</td> : <td className="muted">{d.visibility}</td>}
            <td className="muted">{d.updatedAt.toLocaleDateString("en-US", { dateStyle: "medium" })}</td>
            <td className="muted">{d.legal ? "" : "incomplete"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default async function DecksPage({ searchParams }: { searchParams: Promise<{ q?: string; format?: string }> }) {
  const { q = "", format = "" } = await searchParams;
  const me = await currentUser();
  const db = getDb();
  const mine = me ? await listMyDecks(db, me.id).catch(() => []) : [];
  let pub = await listPublicDecks(db, format in FORMATS ? format : undefined).catch(() => [] as DeckSummary[]);
  const r = q.trim() ? search(getPool().index, q) : null;
  if (r) {
    const names = new Set(r.cards.map((c) => c.name));
    pub = pub.filter((d) => d.entries.some((e) => e.section !== "maybe" && names.has(e.name)));
  }

  return (
    <>
      <div className="deck-head">
        <h1>Decks</h1>
        <Link className="button" href="/build">New deck</Link>
      </div>
      {mine.length > 0 && (
        <>
          <h2>Your decks</h2>
          <DeckTable decks={mine} showOwner={false} />
        </>
      )}
      <LocalDecks />
      <h2>Public decks</h2>
      <form className="searchbar" action="/decks" method="get" role="search">
        <input type="search" name="q" defaultValue={q} placeholder="Decks that play a card, e.g. t:dragon" aria-label="Search decks by card" />
        <select name="format" defaultValue={format} aria-label="Format">
          <option value="">All formats</option>
          {Object.values(FORMATS).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
        <button type="submit">Search</button>
      </form>
      {r?.warnings.map((w) => <p key={w} className="error">{w}</p>)}
      {pub.length ? <DeckTable decks={pub} showOwner /> : <p className="muted">No public decks{q || format ? " match" : " yet"}.</p>}
    </>
  );
}
