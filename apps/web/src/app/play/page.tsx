import { PlayMenu } from "../components/play/play-menu";
import { getDb } from "@/db";
import { playState, type PlayState } from "@/lib/play";
import { currentUser } from "@/lib/session";

export const metadata = { title: "Play" };
export const dynamic = "force-dynamic";

const empty: PlayState = { online: [], queues: {}, playing: 0, games: [], tournaments: [], maintenance: null, live: [], me: null };

export default async function PlayPage() {
  const me = await currentUser();
  const initial = await playState(getDb(), me?.id ?? null).catch(() => empty);
  return <PlayMenu initial={initial} signedIn={Boolean(me)} discord={Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET)} />;
}
