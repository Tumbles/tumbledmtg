import type { Metadata } from "next";
import Link from "next/link";
import { search } from "@tbld/search";
import { CardArt } from "../components/card-art";
import { HoverArea } from "../components/hover";
import { realBack } from "../components/decks/stacks";
import { SearchPic } from "../components/search-pic";
import { SearchBar } from "../components/search-bar";
import { cardPictureUrl, getPool } from "@/lib/cards";

const PAGE_SIZE = 40;
/** First visit (no q at all) shows the basic lands; an empty q still lists the whole pool. */
const DEFAULT_QUERY = "t:basic";

export async function generateMetadata({ searchParams }: { searchParams: Promise<{ q?: string }> }): Promise<Metadata> {
  const { q } = await searchParams;
  return { title: q ? `Search: ${q}` : "Cards", robots: q ? { index: false } : undefined };
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  const { q: qParam, page: pageParam } = await searchParams;
  const q = qParam ?? "";
  const result = search(getPool().index, qParam === undefined ? DEFAULT_QUERY : q);
  // Basic lands list every art, one tile each.
  const tiles = result.cards.flatMap((c) => (c.basicVersions?.length ? [...new Set(c.basicVersions.map((v) => v.picture))].map((picture) => ({ ...c, picture })) : [c]));
  const pages = Math.max(1, Math.ceil(tiles.length / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Number.parseInt(pageParam ?? "1", 10) || 1));
  const shown = tiles.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const href = (p: number) => `/search?${new URLSearchParams({ ...(qParam !== undefined ? { q } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`;

  const pager = pages > 1 && (
    <p className="pager">
      <span className="muted">Page {page} of {pages}</span>
      {page > 1 ? <Link href={href(page - 1)} className="button">Previous page</Link> : <span className="button disabled" aria-disabled="true">Previous page</span>}
      {page < pages ? <Link href={href(page + 1)} className="button">Next page</Link> : <span className="button disabled" aria-disabled="true">Next page</span>}
    </p>
  );

  return (
    <>
      <SearchBar q={q} />
      <p className="muted">
        {result.cards.length.toLocaleString("en-US")} {result.cards.length === 1 ? "card" : "cards"} ·{" "}
        <Link href="/search/syntax">syntax</Link>
      </p>
      {result.warnings.map((w) => (
        <p key={w} className="error">{w}</p>
      ))}
      {pager}
      <HoverArea className="grid">
        {shown.map((c) => (
          <Link key={`${c.name}:${c.picture}`} href={`/card/${encodeURIComponent(c.name)}`} className="tile" {...(realBack(c) && cardPictureUrl(c.picture) ? { "data-name": c.name, "data-pic": cardPictureUrl(c.picture)!, "data-pic2": realBack(c)! } : {})}>
            {cardPictureUrl(c.picture) ? <SearchPic src={cardPictureUrl(c.picture)!} alt={c.name} /> : <CardArt name={c.name} picture={c.picture} />}
            {c.status !== "implemented" && <div className="watermark">Not yet scripted</div>}
          </Link>
        ))}
      </HoverArea>
      {pager}
    </>
  );
}
