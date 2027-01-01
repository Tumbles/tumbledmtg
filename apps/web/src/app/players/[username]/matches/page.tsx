import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { MatchHistoryTable } from "../../../components/match-history-table";
import { getDb } from "@/db";
import { user } from "@/db/schema";
import { isBotName } from "@/lib/bot";
import { displayName, matchHistory } from "@/lib/play";

export const dynamic = "force-dynamic";
type Params = Promise<{ username: string }>;
type Search = Promise<{ page?: string; bot?: string }>;

const PER_PAGE = 18;
const isBot = (h: { source: string; opponent: string; opponentUsername: string | null }) => h.source === "ai" || (!h.opponentUsername && isBotName(h.opponent));

async function load(username: string) {
  const [u] = await getDb().select({ id: user.id, name: displayName, username: user.username }).from(user)
    .where(eq(user.username, decodeURIComponent(username).toLowerCase()));
  return u ?? null;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const u = await load((await params).username).catch(() => null);
  return { title: u ? `${u.name}: match history` : "Player not found" };
}

export default async function MatchHistoryPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const u = await load((await params).username).catch(() => null);
  if (!u) notFound();
  const sp = await searchParams;
  const all = await matchHistory(getDb(), u.id, 5000);
  const hideBot = sp.bot === "hide";
  const shown = hideBot ? all.filter((h) => !isBot(h)) : all;
  const pages = Math.max(1, Math.ceil(shown.length / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(sp.page)) || 1));
  const rows = shown.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const won = all.filter((h) => h.result === "win").length;
  const lost = all.filter((h) => h.result === "loss").length;
  const vsBot = all.filter(isBot).length;
  const href = (p: number, bot = hideBot) => {
    const q = new URLSearchParams();
    if (bot) q.set("bot", "hide");
    if (p > 1) q.set("page", String(p));
    const s = q.toString();
    return `/players/${u.username}/matches${s ? `?${s}` : ""}`;
  };
  // Page numbers: the first three, the neighbours of the current page and the last, with gaps marked
  const nums = [...new Set([1, 2, 3, page - 1, page, page + 1, pages].filter((n) => n >= 1 && n <= pages))].sort((a, b) => a - b);
  return (
    <>
      <p className="small"><Link href={`/players/${u.username}`}>← Back to profile</Link></p>
      <h1>{u.name}: match history</h1>
      {all.length > 0 && <p className="muted">{all.length} {all.length === 1 ? "match" : "matches"} · {won} won, {lost} lost{vsBot > 0 && ` · ${vsBot} against TumbleBot`}</p>}
      {all.length > 0 && (
        <div className="mh-controls">
          {vsBot > 0 && <Link className={`mh-toggle${hideBot ? " on" : ""}`} href={href(1, !hideBot)} role="checkbox" aria-checked={hideBot}><span className="mh-box" aria-hidden>{hideBot ? "✓" : ""}</span>Hide games against TumbleBot</Link>}
          <span className="muted small">{shown.length ? `Showing ${(page - 1) * PER_PAGE + 1}–${(page - 1) * PER_PAGE + rows.length} of ${shown.length}` : "Nothing to show"}</span>
        </div>
      )}
      {rows.length ? <MatchHistoryTable history={rows} /> : <p className="muted">{all.length ? "Every match was against TumbleBot." : "No matches yet."}</p>}
      {pages > 1 && (
        <nav className="deck-pager mh-pager" aria-label="Pages">
          {page > 1 ? <Link href={href(page - 1)}>‹ Newer</Link> : <span className="off">‹ Newer</span>}
          {nums.map((n, i) => (
            <span key={n} className="mh-num">
              {i > 0 && n - nums[i - 1]! > 1 && <span className="muted">…</span>}
              {n === page ? <b className="cur">{n}</b> : <Link href={href(n)}>{n}</Link>}
            </span>
          ))}
          {page < pages ? <Link href={href(page + 1)}>Older ›</Link> : <span className="off">Older ›</span>}
        </nav>
      )}
    </>
  );
}
