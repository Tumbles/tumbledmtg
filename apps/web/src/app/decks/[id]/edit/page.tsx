import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import type { Visibility } from "@tbld/rules";
import { BuilderLoader } from "../../../components/builder/loader";
import { getDb } from "@/db";
import { PICTURE_BASE } from "@/lib/cards";
import { getDeck, updateDeckCards } from "@/lib/decks";
import { currentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Deckbuilder", robots: { index: false } };

export default async function EditDeckPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ autosave?: string }> }) {
  const { id } = await params;
  const me = await currentUser();
  if (me) await updateDeckCards(getDb(), me.id, id).catch(() => {});
  const d = await getDeck(getDb(), id, me?.id ?? null);
  if (!d) notFound();
  if (d.ownerId !== me?.id || d.published) redirect(`/decks/${id}`);
  const autosave = Number((await searchParams).autosave);
  return (
    <BuilderLoader
      start={{ id: d.id, name: d.name, format: d.format, visibility: d.visibility as Visibility, description: d.description, list: d.list }}
      signedIn
      pictureBase={PICTURE_BASE}
      open={{ autosave: Number.isInteger(autosave) ? autosave : null, local: null, localAutosave: null }}
    />
  );
}
