import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getFormat, validate } from "@tbld/rules";
import { loadDeckOrigins } from "../../components/decks/row-data";
import { DeckRow } from "../../components/decks/deck-row";
import { TumbleBotButton } from "../../components/decks/tumblebot-button";
import { loadDeckArts } from "../../components/tournaments/deck-preview";
import { getDb } from "@/db";
import { artUrl } from "@/lib/art";
import { findCard, isLandName } from "@/lib/cards";
import { deckColors } from "@/lib/deck-colors";
import type { TierEntry } from "@/lib/deck-art";
import { listPublicDecksRanked } from "@/lib/decks";
import { listKeystone } from "@/lib/keystone";
import { activeMatchId } from "@/lib/play";
import { PLAY_FORMATS } from "@/lib/play-config";
import { currentGuestId, currentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Pick a deck", description: "Try TumbledMTG's custom rules and online client in a game against TumbleBot." };
export const dynamic = "force-dynamic";

/** The visitors' way into a game: the public decks that can be played now, each with its own Play button. Signed-in players have the popup on the Play page. */
export default async function PickDeckPage() {
  if (await currentUser()) redirect("/play");
  const db = getDb();
  const guest = await currentGuestId();
  const running = guest ? await activeMatchId(db, guest) : null;
  const decks = (await listPublicDecksRanked(db, "", PLAY_FORMATS)).filter((d) => {
    const v = validate(getFormat(d.format), d.entries, findCard);
    return v.legal && v.playableOnline;
  });
  const keystone = await listKeystone(db).catch(() => [] as TierEntry[]);
  const arts = await loadDeckArts(decks.map((d) => d.id), keystone).catch(() => new Map<string, string>());
  const origins = await loadDeckOrigins(decks.map((d) => d.id)).catch(() => new Map<string, "Tournament" | "League">());
  return (
    <>
      <h1>Pick a deck</h1>
      <p className="muted">Try TumbledMTG&apos;s custom rules and online client in a game against TumbleBot.</p>
      {running && (
        <div className="notice go">
          <span>You have a game in progress.</span>
          <a className="button" href={`/matches/${running}/play`}>Go to match</a>
        </div>
      )}
      <div className="deck-rows-list">
        {decks.map((d) => (
          <DeckRow key={d.id} id={d.id} name={d.name} owner={d.owner} origin={origins.get(d.id)} date={d.updatedAt.toLocaleDateString("en-US", { dateStyle: "medium" })} stars={d.stars} art={artUrl(arts.get(d.id), "row")}
            colors={deckColors(d.entries, (n) => (isLandName(n) ? [] : findCard(n)?.colors))}>
            <TumbleBotButton deckId={d.id} label="Play" />
          </DeckRow>
        ))}
      </div>
      {!decks.length && <p className="muted">No public deck can be played online right now.</p>}
    </>
  );
}
