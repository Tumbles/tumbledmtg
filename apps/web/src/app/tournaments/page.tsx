import type { Metadata } from "next";
import Link from "next/link";
import { LocalTime } from "../components/tournaments/local-time";
import { getDb } from "@/db";
import { currentUser } from "@/lib/session";
import { STATUS_LABELS, STRUCTURE_LABELS } from "@/lib/tournament-config";
import { isAdmin, isOrganiser, schedule, type ScheduleRow } from "@/lib/tournaments";

export const metadata: Metadata = { title: "Tournaments" };
export const dynamic = "force-dynamic";

function Rows({ rows, past }: { rows: ScheduleRow[]; past?: boolean }) {
  return (
    <table className="deck-table tour-list first-wide">
      <thead><tr><th>Tournament</th>{!past && <th>Starts</th>}<th>Type</th><th>Players</th><th>{past ? "Winner" : "Status"}</th>{past && <th>Date</th>}</tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <td><Link href={`/tournaments/${r.id}`}>{r.name}</Link></td>
            {!past && <td className="muted"><LocalTime iso={r.startsAt.toISOString()} /></td>}
            <td className="muted">{STRUCTURE_LABELS[r.structure] ?? r.structure}</td>
            <td>{r.players}</td>
            <td className="muted">{!past ? STATUS_LABELS[r.status] : r.status === "cancelled" ? "Cancelled"
              : r.winnerUsername ? <Link href={`/players/${r.winnerUsername}`}>{r.winner}</Link> : r.winner ?? ""}</td>
            {past && <td className="muted"><LocalTime iso={r.startsAt.toISOString()} long /></td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default async function TournamentsPage() {
  const me = await currentUser();
  const db = getDb();
  const { live, past } = await schedule(db).catch(() => ({ live: [], past: [] }));
  const organiser = await isOrganiser(db, me?.id).catch(() => false);
  const admin = await isAdmin(db, me?.id).catch(() => false);
  return (
    <>
      <div className="play-head">
        <h1>Tournaments</h1>
        <span className="spacer" />
        {organiser && <Link className="button" href="/tournaments/organise">Organise</Link>}
        {admin && <Link className="button secondary" href="/admin">Admin</Link>}
      </div>
      <h2>Upcoming and running</h2>
      {live.length ? <Rows rows={live} /> : <p className="muted">Nothing scheduled right now.</p>}
      <h2>Past tournaments</h2>
      {past.length ? <Rows rows={past} past /> : <p className="muted">None yet.</p>}
    </>
  );
}
