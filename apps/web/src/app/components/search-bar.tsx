/** `keep` holds the search page's filter buttons, which a new search leaves as they are. */
/** `full` spells the example out in full words (the home page); the search page keeps the short forms. */
export function SearchBar({ q = "", keep = {}, full = false }: { q?: string; keep?: Record<string, string>; full?: boolean }) {
  return (
    <form action="/search" method="get" className="searchbar" role="search">
      <input type="search" name="q" defaultValue={q} placeholder={full ? "Search cards, e.g. type:creature color<=wu manavalue<=3" : "Search cards, e.g. t:creature c<=wu mv<=3"} aria-label="Search cards" />
      {Object.entries(keep).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <button type="submit">Search</button>
    </form>
  );
}
