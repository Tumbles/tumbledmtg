import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BugStatusButton } from "../../components/admin-bug-status";
import { getDb } from "@/db";
import { listBugReports } from "@/lib/bug-reports";
import { currentUser } from "@/lib/session";
import { isAdmin } from "@/lib/tournaments";

export const metadata: Metadata = { title: "Bug reports" };
export const dynamic = "force-dynamic";

export default async function BugsPage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const me = await currentUser();
  const db = getDb();
  if (!(await isAdmin(db, me?.id).catch(() => false))) notFound();
  const showDone = (await searchParams).done === "1";
  const status = showDone ? "done" : "open";
  const reports = await listBugReports(db, status);
  return (
    <>
      <h1>Bug reports</h1>
      <p>
        <Link href="/admin">Admin</Link> · {showDone ? <Link href="/admin/bugs">Show open</Link> : <Link href="/admin/bugs?done=1">Show done</Link>}
      </p>
      {!reports.length && <p className="muted">No {status} reports.</p>}
      {reports.map((r) => (
        <div key={r.id} className="panel" style={{ marginBottom: 12 }}>
          <div className="small muted">
            {r.createdAt.toISOString().replace("T", " ").slice(0, 16)} UTC · {r.source === "game" ? "In game" : "Website"} · {r.reporter ?? "anonymous"}
            {r.matchId && <> · match {r.matchId}</>}
          </div>
          <p style={{ whiteSpace: "pre-wrap" }}>{r.message}</p>
          {r.pageUrl && <div className="small muted">{r.pageUrl}</div>}
          {r.userAgent && <div className="small muted">{r.userAgent}</div>}
          {r.details && (
            <details>
              <summary className="small">Game log and details</summary>
              <pre style={{ whiteSpace: "pre-wrap", maxHeight: 400, overflow: "auto" }}>{r.details}</pre>
            </details>
          )}
          <BugStatusButton id={r.id} status={r.status === "done" ? "done" : "open"} />
        </div>
      ))}
    </>
  );
}
