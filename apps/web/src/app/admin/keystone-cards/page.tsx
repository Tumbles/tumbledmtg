import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { KeystoneEditor } from "../../components/admin-keystone";
import { getDb } from "@/db";
import { cardPictureUrl, findCard } from "@/lib/cards";
import { listKeystone } from "@/lib/keystone";
import { currentUser } from "@/lib/session";
import { isAdmin } from "@/lib/tournaments";

export const metadata: Metadata = { title: "Keystone Cards", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function KeystonePage() {
  const me = await currentUser();
  const db = getDb();
  if (!(await isAdmin(db, me?.id).catch(() => false))) notFound();
  const list = (await listKeystone(db)).map((e) => ({ ...e, pic: cardPictureUrl(findCard(e.name)?.picture) ?? null }));
  return (
    <>
      <p className="small"><Link href="/admin">← Admin</Link></p>
      <h1>Keystone Cards</h1>
      <p className="muted">
        A deck&apos;s art is its keystone card: the main-deck card with the highest score, where a card&apos;s score is its copies in the main deck plus its tier number (so each tier is worth one extra copy). Equal scores go to the higher tier, then to the one higher in the tier.
        Every card is in tier 1 until raised (basic lands are never picked). In tier 1, ties go to the card the deck page lists first, a nonbasic land after all others.
      </p>
      <KeystoneEditor initial={list} />
    </>
  );
}
