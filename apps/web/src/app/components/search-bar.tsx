"use client";
import { useRef } from "react";

/** `tags` (standalone search only) adds a Tags dropdown under the Search button; picking one appends `is:<tag>` to the box. */
export function SearchBar({ q = "", tags }: { q?: string; tags?: string[] }) {
  const input = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDetailsElement>(null);
  const add = (tag: string) => {
    const el = input.current;
    if (!el) return;
    el.value = `${el.value.trimEnd()} is:${tag}`.trimStart();
    if (menu.current) menu.current.open = false;
    el.focus();
  };
  return (
    <form action="/search" method="get" className="searchbar" role="search">
      <input ref={input} type="search" name="q" defaultValue={q} placeholder='Search cards, e.g. t:creature c<=wu mv<=3' aria-label="Search cards" />
      <div className="searchbar-side">
        <button type="submit">Search</button>
        {tags && tags.length > 0 && (
          <details ref={menu} className="tagmenu">
            <summary className="button">Tags</summary>
            <ul>
              {tags.map((t) => (
                <li key={t}><button type="button" onClick={() => add(t)}>{t.toUpperCase()}</button></li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </form>
  );
}
