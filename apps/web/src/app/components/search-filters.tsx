"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { filterParams, filtersActive, NO_FILTERS, statsActive, withTag, withTextTerm, type Bounds, type Filters, type SortKey } from "@/lib/card-filters";
import { ColourFilter, FilterButton, SortMenu, StatsFilter, TagList, TextButton, TypeFilter } from "./card-filters";

const box = () => document.querySelector<HTMLInputElement>('.searchbar input[name="q"]');

/** The search page's filter buttons. Their state lives in the URL, so paging, reloading and links keep it. */
export function SearchFilters({ filters, sort, hasQ, types, tags, bounds }: { filters: Filters; sort: SortKey; hasQ: boolean; types: string[]; tags: string[]; bounds: Bounds }) {
  const router = useRouter();
  const [f, setF] = useState(filters);
  const [s, setS] = useState(sort);
  const fromUrl = JSON.stringify({ ...filterParams(filters), sort });
  const sent = useRef(fromUrl);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // The URL changed by itself (back button, a link): show what it says
  useEffect(() => {
    if (fromUrl === sent.current) return;
    sent.current = fromUrl;
    setF(filters);
    setS(sort);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromUrl]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const change = (next: Filters, nextSort: SortKey = s) => {
    setF(next);
    setS(nextSort);
    clearTimeout(timer.current);
    // A short wait, so dragging a slider doesn't search at every step
    timer.current = setTimeout(() => {
      const params = { ...filterParams(next), ...(nextSort !== "normal" ? { sort: nextSort } : {}) };
      sent.current = JSON.stringify(params);
      const q = box()?.value ?? "";
      const qs = new URLSearchParams({ ...(q || hasQ ? { q } : {}), ...params }).toString();
      router.replace(qs ? `/search?${qs}` : "/search", { scroll: false });
    }, 250);
  };
  const addTag = (tag: string, exclude: boolean) => {
    const el = box();
    if (!el) return;
    el.value = withTag(el.value, tag, exclude);
    el.focus();
  };

  const addText = () => {
    const el = box();
    if (!el) return;
    const next = withTextTerm(el.value);
    el.value = next.query;
    el.focus();
    el.setSelectionRange(next.cursor, next.cursor);
  };

  return (
    <div className="filterbar">
      <TextButton onClick={addText} />
      <FilterButton label="Color" active={f.colors.length > 0}><ColourFilter f={f} onChange={change} /></FilterButton>
      <FilterButton label="Type" active={f.types.length + f.notTypes.length > 0}><TypeFilter f={f} onChange={change} options={types} /></FilterButton>
      <FilterButton label="Stats" active={statsActive(f)}><StatsFilter f={f} onChange={change} bounds={bounds} /></FilterButton>
      <SortMenu sort={s} onChange={(v) => change(f, v)} />
      <FilterButton label="Tags" active={false}>{(close) => <TagList tags={tags} query={box()?.value ?? ""} onPick={(t, x) => { addTag(t, x); close(); }} />}</FilterButton>
      {filtersActive(f) && <button type="button" className="link" onClick={() => change(NO_FILTERS)}>Clear</button>}
    </div>
  );
}
