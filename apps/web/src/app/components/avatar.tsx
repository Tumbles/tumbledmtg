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

/** A name without the old Discord number ("Tumbles#3232" shows as "Tumbles"). Display only: stored names and profile links keep it. */
export const plainName = (name: string) => name.replace(/#\d{1,4}$/, "");

/** A player's avatar and name, linking to their profile when they have a username. `plain` drops the old Discord number from the shown name. */
export function PlayerLink({ username, name: full, plain = false }: { username: string | null | undefined; name: string; plain?: boolean }) {
  const name = plain ? plainName(full) : full;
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
