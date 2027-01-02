import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { PlayAgain } from "../../../components/play/play-again";
import { gameOrigin } from "@/lib/game-server";
import { currentGuestId, currentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Play again", robots: { index: false } };
export const dynamic = "force-dynamic";

/** Where the game window's Play Again button sends a guest: the same deck against TumbleBot again (?deck=, and ?match= the game just ended). */
export default async function AgainPage({ searchParams }: { searchParams: Promise<{ deck?: string; match?: string }> }) {
  const { deck, match } = await searchParams;
  if (await currentUser()) redirect("/play");
  if (!deck || !(await currentGuestId())) redirect("/play/tumblebot");
  // The game starts by itself only when the visitor came from the game: a link on another site gets a button instead
  const from = (await headers()).get("referer");
  const auto = Boolean(from && URL.canParse(from) && new URL(from).origin === gameOrigin());
  return <PlayAgain deckId={deck} previous={match ?? null} auto={auto} />;
}
