/** Maps URLs of the old site to their new pages. Returns null when there is no new page (yet). */
export function legacyRedirect(pathname: string): string | null {
  let path: string;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const card = /^\/card=(.+)$/.exec(path);
  if (card) return `/card/${encodeURIComponent(card[1]!)}`;

  // Old decklists were imported under their old IDs
  const decklist = /^\/decklist=([\w-]+)$/.exec(path);
  if (decklist) return `/decks/${decklist[1]}`;

  // Old tournament pages: by Challonge ID or URL name
  const tournament = /^\/tournament=([\w-]+)$/.exec(path);
  if (tournament) return /^\d+$/.test(tournament[1]!) ? `/tournaments/challonge-${tournament[1]}` : "/tournaments";

  const search = /^\/search=(.*?)(?:&pg=(\d+))?$/.exec(path);
  if (search) {
    const q = search[1] === "null" ? "" : search[1]!;
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (search[2] && search[2] !== "1") params.set("page", search[2]);
    const qs = params.toString();
    return qs ? `/search?${qs}` : "/search";
  }

  const fixed: Record<string, string> = {
    "/standardrules": "/rules/standard",
    "/duplexrules": "/rules/standard",
    "/advancedsearch": "/search/syntax",
    "/signup": "/sign-up",
    "/settings": "/account",
    "/logout": "/",
  };
  return fixed[path] ?? null;
}
