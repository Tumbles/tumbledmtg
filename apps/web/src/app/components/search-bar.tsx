export function SearchBar({ q = "" }: { q?: string }) {
  return (
    <form action="/search" method="get" className="searchbar" role="search">
      <input type="search" name="q" defaultValue={q} placeholder='Search cards, e.g. t:creature c<=wu mv<=3' aria-label="Search cards" />
      <button type="submit">Search</button>
    </form>
  );
}
