import type { Metadata } from "next";
import type { DeckList } from "@tbld/rules";
import { BuilderLoader } from "../components/builder/loader";
import type { StartDeck } from "../components/builder/builder";
import { getDb } from "@/db";
import { PICTURE_BASE } from "@/lib/cards";
import { getDeck } from "@/lib/decks";
import { currentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Deckbuilder", robots: { index: false } };

type Search = Promise<{ from?: string; format?: string; autosave?: string; local?: string; localAutosave?: string }>;

/** A copy of a deck's list without the IDs that the server fills in. */
const copyList = (l: DeckList): DeckList => ({ categories: l.categories, entries: l.entries.map(({ cardId, cardVersionId, basicArtId, ...e }) => e), placeholders: l.placeholders });

export default async function BuildPage({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const me = await currentUser();
  let start: StartDeck = { id: null, name: "", format: "standard", visibility: "private", description: "", list: null };
  if (sp.from) {
    const d = await getDeck(getDb(), sp.from, me?.id ?? null).catch(() => null);
    if (d) start = { ...start, name: `Copy of ${d.name}`, format: d.format, description: d.description, list: copyList({ ...d.list, placeholders: d.placeholders }) };
  }
  const autosave = Number(sp.autosave);
  return (
    <BuilderLoader
      start={start}
      signedIn={Boolean(me)}
      pictureBase={PICTURE_BASE}
      open={{ autosave: Number.isInteger(autosave) ? autosave : null, local: sp.local ?? null, localAutosave: sp.localAutosave ?? null }}
    />
  );
}
