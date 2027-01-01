import type { Metadata } from "next";
import Link from "next/link";
import { FORMATS, getFormat } from "@tbld/rules";
import { searchDecks } from "@tbld/search";
import { ColorBar } from "../components/decks/color-bar";
import { DeckRow } from "../components/decks/deck-row";
import { loadDeckRowData } from "../components/decks/row-data";
import { CollapsibleSection } from "../components/decks/collapsible-section";
import { LocalDecks } from "../components/decks/local-decks";
import { getDb } from "@/db";
import { findCard, getPool, isLandName } from "@/lib/cards";
import { deckColors } from "@/lib/deck-colors";
import { listMyDecks, listPublicDecks, type DeckSummary } from "@/lib/decks";
import { BotFace, BotPickIcon } from "../components/bot-face";
import { currentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Decks" };

const PER_PAGE = 20;

/** The deck's colour bar; lands are left out: the pool lists the colours a land makes, which would colour a deck of colourless cards. */
function DeckColorBar({ entries }: { entries: DeckSummary["entries"] }) {
  return <ColorBar shares={deckColors(entries, (n) => (isLandName(n) ? [] : findCard(n)?.colors))} />;
}

/** Columns: stars (only old decklists have any so far), colour bar, title, creator (blank on your own decks), format (blank for Standard), date, and an ✕ when the deck isn't legal. */
function DeckTable({ decks, showOwner }: { decks: DeckSummary[]; showOwner: boolean }) {
  return (
    <table className="deck-table deck-rows">
      <tbody>
        {decks.map((d) => (
          <tr key={d.id}>
            <td className="stars-cell">{d.stars > 0 ? <span title={`${d.stars} ${d.stars === 1 ? "star" : "stars"}`}>{"★".repeat(Math.min(d.stars, 4))}</span> : null}</td>
            <td className="bar-cell"><DeckColorBar entries={d.entries} /></td>
            <td><Link href={`/decks/${d.id}`}>{d.name}</Link></td>
            {showOwner ? <td className="muted">{d.owner}</td> : <td />}
            <td className="muted"></td>
            <td className="muted">{d.updatedAt.toLocaleDateString("en-US", { dateStyle: "medium" })}</td>
            <td className="legal-cell">{!d.legal ? <span className="error" title="Not legal in its format" aria-label="Not legal in its format">✕</span> : d.botPick ? <BotPickIcon /> : null}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default async function DecksPage({ searchParams }: { searchParams: Promise<{ q?: string; format?: string; stars?: string; bot?: string; page?: string }> }) {
  const { q = "", format = "", stars = "", bot = "", page: pageParam = "" } = await searchParams;
  const botOnly = bot === "1";
  // The Stars button steps through minimums of 0 to 5, then back to 0
  const minStars = Math.min(5, Math.max(0, Math.floor(Number(stars)) || 0));
  const nextStars = (minStars + 1) % 6;
  const starsHref = `/decks?${new URLSearchParams({ ...(q && { q }), ...(format && { format }), ...(nextStars > 0 && { stars: String(nextStars) }), ...(botOnly && { bot: "1" }) })}`;
  const botHref = `/decks?${new URLSearchParams({ ...(q && { q }), ...(format && { format }), ...(minStars > 0 && { stars: String(minStars) }), ...(!botOnly && { bot: "1" }) })}`;
  const me = await currentUser();
  const db = getDb();
  const mine = me ? await listMyDecks(db, me.id).catch(() => []) : [];
  let pub = await listPublicDecks(db, format in FORMATS ? format : undefined).catch(() => [] as DeckSummary[]);
  if (minStars) pub = pub.filter((d) => d.stars >= minStars);
  if (botOnly) pub = pub.filter((d) => d.botPick);
  const r = q.trim() ? searchDecks(getPool().index, q, pub, (d) => ({ title: d.name, cards: d.entries.filter((e) => e.section !== "maybe").map((e) => e.name) })) : null;
  if (r) pub = r.decks;
  const pages = Math.max(1, Math.ceil(pub.length / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(pageParam)) || 1));
  const shown = pub.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const data = await loadDeckRowData(shown.map((d) => d.id)).catch(() => new Map());
  const pageHref = (n: number) => `/decks?${new URLSearchParams({ ...(q && { q }), ...(format && { format }), ...(minStars > 0 && { stars: String(minStars) }), ...(botOnly && { bot: "1" }), ...(n > 1 && { page: String(n) }) })}`;

  return (
    <>
      <h1 className="sr-only">Decks</h1>
      <div className="decks-top">
        <Link className="button" href="/build">New deck</Link>
        <LocalDecks />
      </div>
      {mine.length > 0 && (
        <CollapsibleSection title="Your decks" storageKey="tbld.decks.mine.collapsed">
          <DeckTable decks={mine} showOwner={false} />
        </CollapsibleSection>
      )}
      <h2>Public decklists</h2>
      <form className="searchbar" action="/decks" method="get" role="search">
        <input type="search" name="q" defaultValue={q} placeholder="Search deck titles, or by card info (name:bolt, t:dragon, o:flying, etc)" aria-label="Search decks by title or card" />
        {format && <input type="hidden" name="format" value={format} />}
        {minStars > 0 && <input type="hidden" name="stars" value={minStars} />}
        {botOnly && <input type="hidden" name="bot" value="1" />}
        <button type="submit">Search</button>
        <Link className={`button stars-filter${minStars > 0 ? " on" : " secondary"}`} href={starsHref} replace scroll={false} title="Minimum stars" aria-label={`Minimum stars: ${minStars}`}>★ ≥ {minStars}</Link>
        <Link className={`button stars-filter${botOnly ? " on" : " secondary"}`} href={botHref} replace scroll={false} title="TumbleBot's Choice" aria-label="TumbleBot's Choice" aria-pressed={botOnly}><BotFace /></Link>
      </form>
      {r?.warnings.map((w) => <p key={w} className="error">{w}</p>)}
      {pub.length ? (
        <>
          <div className="deck-rows-list">
            {shown.map((d) => {
              const x = data.get(d.id);
              return (
                <DeckRow key={d.id} id={d.id} name={d.name} owner={d.owner} origin={x?.origin} date={d.updatedAt.toLocaleDateString("en-US", { dateStyle: "medium" })} stars={d.stars} colors={x?.colors ?? []} art={x?.art ?? null}>
                  {!d.legal ? <span className="error" title="Not legal in its format" aria-label="Not legal in its format">✕</span> : d.botPick ? <BotPickIcon /> : null}
                </DeckRow>
              );
            })}
          </div>
          {pages > 1 && (
            <nav className="deck-pager" aria-label="Pages">
              {page > 1 ? <Link href={pageHref(page - 1)}>‹ Newer</Link> : <span className="off">‹ Newer</span>}
              <span>Page {page} of {pages}</span>
              {page < pages ? <Link href={pageHref(page + 1)}>Older ›</Link> : <span className="off">Older ›</span>}
            </nav>
          )}
        </>
      ) : <p className="muted">No public decklists{q || format || minStars || botOnly ? " match" : " yet"}.</p>}
    </>
  );
}
