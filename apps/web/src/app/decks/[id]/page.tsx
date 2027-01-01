import { PlayerLink } from "../../components/avatar";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { countedEntries, exportDeckText, fromList, getFormat, highestArt, validate, type Row } from "@tbld/rules";
import { AnalysisButton } from "../../components/decks/analysis-button";
import { BotPickButton, CopyButton, DeleteDeckButton, PublishDeckButton } from "../../components/decks/deck-actions";
import { DeckStacks, landsLast, realBack, sectionGroups } from "../../components/decks/stacks";
import { DeckViewToggle } from "../../components/decks/view-toggle";
import { HoverArea } from "../../components/hover";
import { Mana } from "../../components/mana";
import { getDb } from "@/db";
import { cardPictureUrl, findCard, getPool } from "@/lib/cards";
import { canDeletePublishedList, deckEventUse, getDeck, versionInfo, type VersionInfo } from "@/lib/decks";
import { deckTrophies, monthLabel } from "@/lib/leagues";
import { currentUser } from "@/lib/session";
import { isAdmin } from "@/lib/tournaments";

type Params = Promise<{ id: string }>;
type Search = Promise<{ v?: string }>;

async function load(id: string, v?: string) {
  const me = await currentUser();
  const versionNo = Number(v) > 0 ? Math.floor(Number(v)) : undefined;
  return { me, d: await getDeck(getDb(), id, me?.id ?? null, versionNo).catch(() => null) };
}

export async function generateMetadata({ params, searchParams }: { params: Params; searchParams: Search }): Promise<Metadata> {
  const { d } = await load((await params).id, (await searchParams).v);
  if (!d) return { title: "Deck not found" };
  return { title: d.name, description: `Deck by ${d.owner}`, robots: d.visibility === "public" ? undefined : { index: false } };
}

const month = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

export default async function DeckPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { me, d } = await load((await params).id, (await searchParams).v);
  if (!d) notFound();
  const format = getFormat(d.format);
  const state = fromList(d.list, d.format);
  const v = validate(format, countedEntries(state), findCard);
  const versions = await versionInfo(getDb(), d.list.entries).catch(() => new Map<number, VersionInfo>());
  const deletableList = d.published && me?.id === d.ownerId && (await canDeletePublishedList(getDb(), me.id, d.id).catch(() => false));
  const source = d.published && d.sourceDeckId && me?.id === d.ownerId ? await getDeck(getDb(), d.sourceDeckId, me.id).catch(() => null) : null;
  const eventUse = d.published ? await deckEventUse(getDb(), d.id).catch(() => null) : null;
  const admin = d.visibility === "public" && (await isAdmin(getDb(), me?.id).catch(() => false));
  const trophies = await deckTrophies(getDb(), d.id, d.versionNo).catch(() => []);
  const versionOf = new Map(d.list.entries.map((e) => [`${e.section}:${e.name}`, e.cardVersionId]));

  // The cards of a section with the card versions in the list, as on the trait comparison page; where only the picture or wording has changed, today's card
  const cardsIn = (section: string) => countedEntries(state).filter((e) => e.section === section).flatMap((e) => {
    const version = versionOf.get(`${section}:${e.name}`);
    const saved = versions.get(version ?? -1);
    const now = findCard(e.name);
    const card = saved && !saved.current ? { ...saved.card, name: now?.name ?? saved.card.name } : now ?? saved?.card;
    return card ? [{ card, count: e.count, version }] : [];
  });
  const mainCards = cardsIn("main");
  const backCosts = Object.fromEntries(mainCards.flatMap(({ card }) => { const c = getPool().backCosts[card.name]; return c ? [[card.name, c]] : []; }));

  const resolve = (section: string, row: Row, art?: string | null) => {
    const c = findCard(row.name);
    const vid = versionOf.get(`${section}:${row.name}`);
    const old = typeof vid === "number" ? versions.get(vid) : undefined;
    // A card that has left the pool still shows as it was; an older version of a card in the pool is marked as such
    const gone = !c && old;
    const stale = old && !old.current;
    const pic = row.arts ? (art === undefined ? highestArt(row) : art) : gone || stale ? old.picture : c?.picture;
    const note = gone ? `Old card · ${month(old.validFrom)}` : stale ? `Old version · ${month(old.validFrom)}` : undefined;
    return { c, old, gone, stale, pic, note };
  };

  const line = (section: string, row: Row) => {
    const { c, old, gone, stale, pic, note } = resolve(section, row);
    return (
      <div key={row.id} className={["line", v.marked.has(row.name) && "bad", stale && "old"].filter(Boolean).join(" ")} data-name={row.name} data-pic={cardPictureUrl(pic) ?? ""} data-note={note}>
        <span className="n">{row.count}</span>
        <span className="name">{c ? <Link href={`/card/${encodeURIComponent(c.name)}`}>{row.name}</Link> : row.name}</span>
        {(c || gone) && <Mana cost={gone || stale ? old!.cost : c!.cost} />}
      </div>
    );
  };

  return (
    <>
      <div className="deck-head">
        <div className="deck-title">
          <h1>{d.name}</h1>
          {d.stars > 0 && <span className="deck-stars" title={`${d.stars} ${d.stars === 1 ? "star" : "stars"}`}>{"★".repeat(Math.min(d.stars, 5))}</span>}
        </div>
        <div className="deck-actions">
          {me?.id === d.ownerId && !d.published && <Link className="button" href={`/decks/${d.id}/edit`}>Edit</Link>}
          {me?.id === d.ownerId && !d.published && d.current && <PublishDeckButton id={d.id} />}
          <Link className="button secondary" href={`/build?from=${d.id}`}>Edit a Copy</Link>
          {me?.id === d.ownerId && !d.published && <DeleteDeckButton id={d.id} />}
          {deletableList && <DeleteDeckButton id={d.id} published />}
          <AnalysisButton entries={mainCards} side={cardsIn("side")} backCosts={backCosts} />
          <CopyButton plain={exportDeckText(d.list, format, findCard, "plain")} />
          {admin && <BotPickButton id={d.id} on={d.botPick} />}
        </div>
      </div>
      <p className="muted deck-details">
        by <PlayerLink username={d.ownerUsername} name={d.owner} />
        {eventUse?.byEvent && (
          <>
            {" · played in "}
            {eventUse.kind === "tournament" ? <Link href={`/tournaments/${eventUse.id}`}>{eventUse.name}</Link> : <Link href={`/league/${eventUse.month}`}>{monthLabel(eventUse.month)} league</Link>}
          </>
        )}
        {" · updated "}{d.updatedAt.toLocaleDateString("en-US", { dateStyle: "medium" })}
      </p>
      {source && !eventUse?.byEvent && <p className="small">Published from your deck <Link href={`/decks/${source.id}`}>{source.name}</Link>.</p>}
      {trophies.length > 0 && <p>{"🏆"} 5–0 in the <Link href="/league">league</Link>: {trophies.map((t, i) => <span key={t}>{i > 0 && ", "}<Link href={`/league/${t}`}>{monthLabel(t)}</Link></span>)}</p>}
      {!d.current && <p className="banner">An older version of this deck. <Link href={`/decks/${d.id}`}>Current version</Link></p>}
      {d.description && <p className="description">{d.description}</p>}
      {v.problems.length > 0 && (
        <p className="small">
          {v.problems.map((p) => <span key={p.text} className={p.kind === "online" ? "muted" : "error"} style={{ display: "block" }}>{p.text}</span>)}
        </p>
      )}
      <DeckViewToggle
        list={<HoverArea>
        {format.sections.map((s) => {
          const sec = state.sections[s.id];
          const rows = sec ? [...sec.loose, ...sec.categories.flatMap((c) => c.rows)] : [];
          if (!sec || !rows.length) return null;
          return (
            <section key={s.id}>
              <h2>{s.label} <span className="muted">({rows.reduce((n, r) => n + r.count, 0)})</span></h2>
              <div className="decklist">
                {sec.loose.length > 0 && <div>{sec.loose.map((r) => line(s.id, r))}</div>}
                {landsLast(sec.categories.filter((c) => c.rows.length)).map((c) => (
                  <div key={c.id}>
                    <div className="cat">{c.name} ({c.rows.reduce((n, r) => n + r.count, 0)})</div>
                    {c.rows.map((r) => line(s.id, r))}
                  </div>
                ))}
              </div>
            </section>
          );
        })}
        </HoverArea>}
        stacks={<>
          {format.sections.map((s) => {
            const sec = state.sections[s.id];
            if (!sec) return null;
            const groups = sectionGroups(sec, s.label, (row, art) => {
              const r = resolve(s.id, row, art);
              const cur = !row.arts && r.c && !r.gone && !r.stale;
              return { pic: cardPictureUrl(r.pic) ?? null, note: r.note, bad: v.marked.has(row.name), split: cur && r.c!.layout === "split", back: cur ? realBack(r.c!) : null };
            });
            if (!groups.length) return null;
            return (
              <section key={s.id}>
                <h2>{s.label} <span className="muted">({groups.reduce((n, g) => n + g.cards.length, 0)})</span></h2>
                <DeckStacks groups={groups} />
              </section>
            );
          })}
        </>}
      />
    </>
  );
}
