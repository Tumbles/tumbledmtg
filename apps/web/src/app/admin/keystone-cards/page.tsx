import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { KeystoneEditor } from "../../components/admin-keystone";
import { getDb } from "@/db";
import { cardPictureUrl, findCard, getPool } from "@/lib/cards";
import { listKeystone } from "@/lib/keystone";
import { currentUser } from "@/lib/session";
import { isAdmin } from "@/lib/tournaments";

export const metadata: Metadata = { title: "Keystone Cards", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function KeystonePage() {
  const me = await currentUser();
  const db = getDb();
  if (!(await isAdmin(db, me?.id).catch(() => false))) notFound();
  const list = await listKeystone(db);
  const pic = (n: string) => cardPictureUrl(findCard(n)?.picture) ?? null;
  const cards = list.map((name) => ({ name, pic: pic(name) }));
  const names = getPool().cards.map((c) => c.name).sort((a, b) => a.localeCompare(b));
  return (
    <>
      <p className="small"><Link href="/admin">← Admin</Link></p>
      <h1>Keystone Cards</h1>
      <p className="muted">A deck&apos;s art is the keystone card it has the most copies of in its main deck; equal counts go to the card higher on this list.</p>
      <KeystoneEditor initial={cards} names={names} />
    </>
  );
}
