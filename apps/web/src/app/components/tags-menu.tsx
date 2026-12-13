"use client";
import { useRef } from "react";

/** A Tags dropdown for the search page: picking one appends `is:<tag>` to the search box. */
export function TagsMenu({ tags }: { tags: string[] }) {
  const menu = useRef<HTMLDetailsElement>(null);
  const add = (tag: string) => {
    const el = document.querySelector<HTMLInputElement>('.searchbar input[name="q"]');
    if (el) {
      el.value = `${el.value.trimEnd()} is:${tag}`.trimStart();
      el.focus();
    }
    if (menu.current) menu.current.open = false;
  };
  return (
    <details ref={menu} className="tagmenu">
      <summary>Tags</summary>
      <ul>
        {tags.map((t) => (
          <li key={t}><button type="button" onClick={() => add(t)}>{t.toUpperCase()}</button></li>
        ))}
      </ul>
    </details>
  );
}
