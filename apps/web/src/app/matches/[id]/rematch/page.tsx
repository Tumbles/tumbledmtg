import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Rematch } from "../../../components/play/rematch";
import { currentPlayerId } from "@/lib/session";

export const metadata: Metadata = { title: "Rematch", robots: { index: false } };
export const dynamic = "force-dynamic";

/** Where the game window's Rematch button leads: TumbleBot starts a new game at once; with a person, both choose a deck first. */
export default async function RematchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!(await currentPlayerId())) redirect(`/sign-in?next=${encodeURIComponent(`/matches/${id}/rematch`)}`);
  return <Rematch matchId={id} />;
}
