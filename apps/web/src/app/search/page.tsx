import type { Metadata } from "next";
import Link from "next/link";
import { search } from "@tbld/search";
import { artLabel } from "@tbld/rules";
import { CardArt } from "../components/card-art";
import { HoverArea } from "../components/hover";
import { realBack } from "../components/decks/stacks";
import { SearchPic } from "../components/search-pic";
import { SearchFilters } from "../components/search-filters";
import { SearchBar } from "../components/search-bar";
import { cardPictureUrl, getPool } from "@/lib/cards";
import { getDb } from "@/db";
import { traitScores } from "@/lib/traits/server";
import { sideScores } from "@/lib/side-scores";
import { filterParams, filterQuery, filtersActive, filtersFromParams, orderedTags, sortCards, sortFromParam, statBounds, traitSort, typeOptions } from "@/lib/card-filters";

const PAGE_SIZE = 40;
/** First visit (no q and no filters) shows the basic lands; an empty q still lists the whole pool. */
const DEFAULT_QUERY = "t:basic";

export async function generateMetadata({ searchParams }: { searchParams: Promise<{ q?: string }> }): Promise<Metadata> {
  const { q } = await searchParams;
  return { title: q ? `Search: ${q}` : "Cards", robots: q ? { index: false } : undefined };
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  const { q: qParam, page: pageParam } = params;
  const q = qParam ?? "";
  const filters = filtersFromParams(params);
  const sort = sortFromParam(params.sort);
  const fp = { ...filterParams(filters), ...(sort !== "normal" ? { sort } : {}) };
  const pool = getPool();
  const result = search(pool.index, qParam === undefined && !filtersActive(filters) ? DEFAULT_QUERY : q, filterQuery(filters));
  // Basic lands list one tile per art number, in number order. When art was replaced the old picture stays on the card for old decks; the newest picture is shown.
  const tiles = sortCards(result.cards, sort, { traits: traitSort(sort) ? await traitScores(getDb()) : null, side: sort === "side" ? await sideScores(getDb()) : null }).flatMap((c) => {
    if (!c.basicVersions?.length) return [{ ...c, artNo: null as number | null }];
    const byNo = new Map<number, string | null>();
    c.basicVersions.forEach((v, i) => byNo.set(Number(artLabel(v.pictureFile, i)), v.picture));
    return [...byNo.entries()].sort((x, y) => x[0] - y[0]).map(([artNo, picture]) => ({ ...c, picture, artNo }));
  });
  const pages = Math.max(1, Math.ceil(tiles.length / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Number.parseInt(pageParam ?? "1", 10) || 1));
  const shown = tiles.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const href = (p: number) => `/search?${new URLSearchParams({ ...(qParam !== undefined ? { q } : {}), ...fp, ...(p > 1 ? { page: String(p) } : {}) })}`;

  const pager = pages > 1 && (
    <p className="pager">
      <span className="muted">Page {page} of {pages}</span>
      {page > 1 ? <Link href={href(page - 1)} className="button">Previous page</Link> : <span className="button disabled" aria-disabled="true">Previous page</span>}
      {page < pages ? <Link href={href(page + 1)} className="button">Next page</Link> : <span className="button disabled" aria-disabled="true">Next page</span>}
    </p>
  );

  return (
    <>
      <SearchBar q={q} keep={fp} />
      <SearchFilters filters={filters} sort={sort} hasQ={qParam !== undefined} types={typeOptions(pool.cards)} tags={orderedTags(pool.index)} bounds={statBounds(pool.cards)} />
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
          <Link key={`${c.name}:${c.artNo ?? c.picture}`} href={`/card/${encodeURIComponent(c.name)}`} className="tile" {...(realBack(c) && cardPictureUrl(c.picture) ? { "data-name": c.name, "data-pic": cardPictureUrl(c.picture)!, "data-pic2": realBack(c)! } : {})}>
            {cardPictureUrl(c.picture) ? <SearchPic src={cardPictureUrl(c.picture)!} alt={c.name} /> : <CardArt name={c.name} picture={c.picture} />}
            {c.artNo !== null && <b className="artno">{c.artNo}</b>}
            {c.status !== "implemented" && <div className="watermark">Not yet scripted</div>}
          </Link>
        ))}
      </HoverArea>
      {pager}
    </>
  );
}
