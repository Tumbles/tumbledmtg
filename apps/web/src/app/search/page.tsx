import type { Metadata } from "next";
import Link from "next/link";
import { search } from "@tbld/search";
import { CardArt } from "../components/card-art";
import { SearchBar } from "../components/search-bar";
import { getPool } from "@/lib/cards";

const PAGE_SIZE = 60;

export async function generateMetadata({ searchParams }: { searchParams: Promise<{ q?: string }> }): Promise<Metadata> {
  const { q } = await searchParams;
  return { title: q ? `Search: ${q}` : "Cards", robots: q ? { index: false } : undefined };
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  const { q = "", page: pageParam } = await searchParams;
  const result = search(getPool().index, q);
  const pages = Math.max(1, Math.ceil(result.cards.length / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Number.parseInt(pageParam ?? "1", 10) || 1));
  const shown = result.cards.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const href = (p: number) => `/search?${new URLSearchParams({ ...(q ? { q } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`;

  const pager = pages > 1 && (
    <p className="pager">
      <span className="muted">Page {page} of {pages}</span>
      {page > 1 && <Link href={href(page - 1)} className="button">Previous page</Link>}
      {page < pages && <Link href={href(page + 1)} className="button">Next page</Link>}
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
      <div className="grid">
        {shown.map((c) => (
          <Link key={c.name} href={`/card/${encodeURIComponent(c.name)}`} className="tile">
            <CardArt name={c.name} picture={c.picture} />
            {c.status !== "implemented" && <span className="badge">Not playable online yet</span>}
          </Link>
        ))}
      </div>
      {pager}
    </>
  );
}
