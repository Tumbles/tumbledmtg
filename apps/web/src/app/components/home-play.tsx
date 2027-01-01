"use client";
import Link from "next/link";
import { BotFace } from "./bot-face";
import { PlayButton } from "./play/play-menu";

/**
 * The signed-in home page's three ways into a game. TumbleBot opens its popup here. Ranked and league go to the Play page,
 * which is where a player waits for an opponent.
 */
export function HomePlay() {
  return (
    <div className="home-play">
      <Link className="button home-play-btn" href="/play">Play Ranked</Link>
      <Link className="button home-play-btn" href="/play">Play League</Link>
      <PlayButton spec={{ kind: "ai" }} className="home-play-btn"><BotFace size={24} />Play vs TumbleBot</PlayButton>
    </div>
  );
}
