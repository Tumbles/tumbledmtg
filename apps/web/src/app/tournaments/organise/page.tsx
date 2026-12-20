import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EditTemplate, TemplateForm, TournamentForm } from "../../components/tournaments/tournament-forms";
import { getDb } from "@/db";
import { currentUser } from "@/lib/session";
import { WEEKDAYS } from "@/lib/tournament-config";
import { isOrganiser, listTemplates } from "@/lib/tournaments";

export const metadata: Metadata = { title: "Organise tournaments" };
export const dynamic = "force-dynamic";

export default async function OrganisePage() {
  const me = await currentUser();
  const db = getDb();
  if (!(await isOrganiser(db, me?.id).catch(() => false))) notFound();
  const templates = await listTemplates(db);
  return (
    <>
      <p><Link href="/tournaments">← Tournaments</Link></p>
      <h1>Organise tournaments</h1>
      <h2>Weekly tournaments</h2>
      {templates.length ? (
        <table className="deck-table tour-list">
          <tbody>
            {templates.map((t) => (
              <tr key={t.id}>
                <td>{t.name}</td>
                <td className="muted">{WEEKDAYS[t.weekday]}s at {t.time} Vancouver time</td>
                <td className="muted">{t.active ? "" : "Stopped"}</td>
                <td><EditTemplate t={{ id: t.id, name: t.name, description: t.description, weekday: t.weekday, time: t.time, active: t.active, botMin: t.botMin, botFill: t.botFill }} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="muted">No weekly template yet.</p>}
      <div className="panel" style={{ maxWidth: 520, marginTop: 12 }}>
        <h2>Add a weekly template</h2>
        <TemplateForm />
      </div>
      <div className="panel" style={{ maxWidth: 520, marginTop: 24 }}>
        <h2>Plan a tournament</h2>
        <TournamentForm />
      </div>
    </>
  );
}
