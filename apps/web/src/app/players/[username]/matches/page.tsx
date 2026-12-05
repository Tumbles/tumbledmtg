import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { MatchHistoryTable } from "../../../components/match-history-table";
import { getDb } from "@/db";
import { user } from "@/db/schema";
import { displayName, matchHistory } from "@/lib/play";

export const dynamic = "force-dynamic";
type Params = Promise<{ username: string }>;

async function load(username: string) {
  const [u] = await getDb().select({ id: user.id, name: displayName, username: user.username }).from(user)
    .where(eq(user.username, decodeURIComponent(username).toLowerCase()));
  return u ?? null;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const u = await load((await params).username).catch(() => null);
  return { title: u ? `${u.name}: match history` : "Player not found" };
}

export default async function MatchHistoryPage({ params }: { params: Params }) {
  const u = await load((await params).username).catch(() => null);
  if (!u) notFound();
  const history = await matchHistory(getDb(), u.id, 1000);
  return (
    <>
      <h1>{u.name}: match history</h1>
      <p><Link href={`/players/${u.username}`}>Back to profile</Link></p>
      {history.length ? <MatchHistoryTable history={history} /> : <p className="muted">No matches yet.</p>}
    </>
  );
}
