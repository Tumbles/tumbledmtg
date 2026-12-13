import Link from "next/link";

/** A player's avatar (api/avatars): their picture, Discord avatar or initials. `version` busts the cache after an upload. */
export function Avatar({ username, size = 24, version }: { username: string | null | undefined; size?: number; version?: number }) {
  if (!username) return null;
  // Twice the shown size, for high-DPI screens
  const src = `/api/avatars/${encodeURIComponent(username)}?s=${size * 2}${version ? `&v=${version}` : ""}`;
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="avatar" src={src} alt="" width={size} height={size} loading="lazy" style={{ width: size, height: size }} />;
}

/** A player's avatar and name, linking to their profile when they have a username. */
export function PlayerLink({ username, name }: { username: string | null | undefined; name: string }) {
  if (!username) return <>{name}</>;
  return (
    <Link href={`/players/${username}`} className="player-link">
      <Avatar username={username} />
      {name}
    </Link>
  );
}
