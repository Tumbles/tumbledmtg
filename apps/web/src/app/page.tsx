import Link from "next/link";
import { SearchBar } from "./components/search-bar";
import { getPool } from "@/lib/cards";

export default function Home() {
  const total = getPool().cards.length;
  return (
    <>
      <h1>TumbledMTG</h1>
      <p className="muted">{total.toLocaleString("en-US")} custom cards.</p>
      <SearchBar />
      <p>
        <Link href="/search/syntax">Search syntax</Link> · <Link href="/rules/standard">TumbledMTG rules</Link> ·{" "}
        <Link href="/rules/duplex">Duplex rules</Link>
      </p>
    </>
  );
}
