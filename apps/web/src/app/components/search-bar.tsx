/** `keep` holds the search page's filter buttons, which a new search leaves as they are. */
export function SearchBar({ q = "", keep = {} }: { q?: string; keep?: Record<string, string> }) {
  return (
    <form action="/search" method="get" className="searchbar" role="search">
      <input type="search" name="q" defaultValue={q} placeholder='Search cards, e.g. t:creature c<=wu mv<=3' aria-label="Search cards" />
      {Object.entries(keep).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <button type="submit">Search</button>
    </form>
  );
}
