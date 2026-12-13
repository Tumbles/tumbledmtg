import Link from "next/link";
import { BOT_AVATAR, isBotName } from "@/lib/bot";

/** A player's avatar (api/avatars): their picture, Discord avatar or initials. `version` busts the cache after an upload. */
export function Avatar({ username, size = 24, version }: { username: string | null | undefined; size?: number; version?: number }) {
  if (!username) return null;
  // Exact pixel sizes, 1x and 2x (high-DPI screens), so the browser never rescales it
  const url = (s: number) => `/api/avatars/${encodeURIComponent(username)}?s=${s}${version ? `&v=${version}` : ""}`;
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="avatar" src={url(size)} srcSet={`${url(size)} 1x, ${url(size * 2)} 2x, ${url(size * 3)} 3x`} alt="" width={size} height={size} loading="lazy" style={{ width: size, height: size }} />;
}

/** A player's avatar and name, linking to their profile when they have a username. */
export function PlayerLink({ username, name }: { username: string | null | undefined; name: string }) {
  if (!username && isBotName(name)) {
    // eslint-disable-next-line @next/next/no-img-element
    return <><img className="avatar" src={BOT_AVATAR} alt="" width={24} height={24} loading="lazy" style={{ width: 24, height: 24 }} />{name}</>;
  }
  if (!username) return <>{name}</>;
  return (
    <Link href={`/players/${username}`} className="player-link">
      <Avatar username={username} />
      {name}
    </Link>
  );
}
