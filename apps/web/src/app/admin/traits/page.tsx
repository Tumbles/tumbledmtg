import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TraitCompare } from "@/app/components/traits/compare";
import { getDb } from "@/db";
import { currentUser } from "@/lib/session";
import { isTraitOwner, traitData } from "@/lib/traits/server";

export const metadata: Metadata = { title: "Trait comparisons", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function TraitsPage() {
  const me = await currentUser();
  const db = getDb();
  if (!(await isTraitOwner(db, me?.id).catch(() => false))) notFound();
  return <TraitCompare start={await traitData(db)} />;
}
