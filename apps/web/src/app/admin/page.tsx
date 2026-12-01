import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RoleForm } from "../components/admin-roles";
import { getDb } from "@/db";
import { currentUser } from "@/lib/session";
import { isAdmin, listStaff } from "@/lib/tournaments";

export const metadata: Metadata = { title: "Admin" };
export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const me = await currentUser();
  const db = getDb();
  if (!(await isAdmin(db, me?.id).catch(() => false))) notFound();
  const staff = await listStaff(db);
  return (
    <>
      <h1>Admin</h1>
      <p><Link href="/tournaments/organise">Organise tournaments</Link></p>
      <h2>Organisers and admins</h2>
      <table className="deck-table">
        <tbody>
          {staff.map((s) => (
            <tr key={s.username}>
              <td><Link href={`/players/${s.username}`}>{s.name || s.username}</Link></td>
              <td><RoleForm username={s.username!} role={(s.role ?? "").includes("admin") ? "admin" : "organiser"} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="panel" style={{ maxWidth: 520, marginTop: 16 }}>
        <h2>Give someone a role</h2>
        <RoleForm />
      </div>
    </>
  );
}
