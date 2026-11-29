import Link from "next/link";
import { notFound } from "next/navigation";
import { gameLabel, PlayButton, PlayShell } from "../../../components/play/play-menu";
import { getDb } from "@/db";
import { getOpenGame } from "@/lib/play";
import { currentUser } from "@/lib/session";

export const metadata = { title: "Custom game", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function SharedGame({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await currentUser();
  const g = await getOpenGame(getDb(), id).catch(() => null);
  if (!g || g.invitedId) notFound();
  return (
    <>
      <h1>{g.host}&apos;s game</h1>
      <p>{gameLabel(g)}{g.locked && " · password"}</p>
      {g.status === "open" ? (
        me?.id === g.hostId ? <p className="muted">This is your game. Send this page&apos;s link to your opponent.</p> : (
          <PlayShell signedIn={Boolean(me)} discord={Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET)} next={`/play/game/${id}`}>
            <PlayButton spec={{ kind: "join", game: g }} className="big">Join game</PlayButton>
          </PlayShell>
        )
      ) : g.matchId ? (
        <p>This game has started. <Link href={`/matches/${g.matchId}`}>Match page</Link></p>
      ) : <p className="muted">This game was cancelled.</p>}
      <p><Link href="/play">Play menu</Link></p>
    </>
  );
}
