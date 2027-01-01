import { desc, eq, sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { SiteCard } from "@tbld/cards";
import { CardArt } from "../../components/card-art";
import { DeckRow } from "../../components/decks/deck-row";
import { loadDeckRowData } from "../../components/decks/row-data";
import { Mana } from "../../components/mana";
import { CardText } from "./card-text";
import { getDb } from "@/db";
import { card as cardTable, cardAlias, cardVersion } from "@/db/schema";
import { cardPictureUrl, findCard } from "@/lib/cards";
import { publicDecksWithCard } from "@/lib/decks";
import { cardScore100, TRAITS } from "@/lib/traits/list";
import { traitScores } from "@/lib/traits/server";

type Params = Promise<{ name: string }>;
const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** A card renamed in the pool keeps its old links: look the old name up in the alias table. */
async function renamedTo(name: string): Promise<string | null> {
  try {
    const rows = await getDb()
      .select({ name: cardTable.name })
      .from(cardAlias)
      .innerJoin(cardTable, eq(cardAlias.cardId, cardTable.id))
      .where(eq(cardAlias.name, name));
    return rows[0]?.name ?? null;
  } catch {
    return null;
  }
}

async function versionsOf(name: string) {
  try {
    return await getDb()
      .select({ versionNo: cardVersion.versionNo, validFrom: cardVersion.validFrom, picture: sql<string | null>`${cardVersion.data}->>'picture'` })
      .from(cardVersion)
      .innerJoin(cardTable, eq(cardVersion.cardId, cardTable.id))
      .where(eq(cardTable.name, name))
      .orderBy(desc(cardVersion.versionNo));
  } catch (e) {
    console.error("card versions unavailable", e);
    return [];
  }
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const c = findCard(decode((await params).name));
  if (!c) return { title: "Card not found" };
  const img = cardPictureUrl(c.picture);
  return {
    title: c.name,
    description: [c.typeLine, c.text].filter(Boolean).join(" — ").slice(0, 200),
    openGraph: { title: c.name, images: img ? [img] : undefined },
    twitter: { card: img ? "summary_large_image" : "summary" },
  };
}

export default async function CardPage({ params }: { params: Params }) {
  const name = decode((await params).name);
  const c = findCard(name);
  if (!c) {
    const renamed = await renamedTo(name);
    if (renamed && findCard(renamed)) redirect(`/card/${encodeURIComponent(renamed)}`);
    notFound();
  }
  const versions = await versionsOf(c.name);
  const decks = await publicDecksWithCard(getDb(), c.name).catch(() => []);
  const rowData = await loadDeckRowData(decks.map((d) => d.id)).catch(() => new Map());
  const scores = await traitScores(getDb()).catch(() => ({}));
  const tokenNames = new Set((c.tokens ?? []).map((t) => t.name));
  const related = c.related.filter((r) => !tokenNames.has(r));
  const pt = (x: { power: string | null; toughness: string | null }) => (x.power !== null ? `${x.power}/${x.toughness}` : null);

  return (
    <div className="card-page">
      <div>
        <CardArt name={c.name} picture={c.picture} big />
        {c.backFace && <p><CardArt name={c.backFace.name} picture={c.backFace.picture} big /></p>}
        {c.tokens && c.tokens.length > 0 && (
          <>
            <h2>{c.tokens.length > 1 ? "Tokens" : "Token"}</h2>
            {c.tokens.map((t) => (
              <p key={t.name}>
                <CardArt name={t.name} picture={t.picture} />
                {!t.picture && <span className="muted">{[t.typeLine, pt(t)].filter(Boolean).join(" · ")}</span>}
              </p>
            ))}
          </>
        )}
      </div>
      <div>
        <h1>{c.name} <Mana cost={c.cost} /></h1>
        <p>{c.typeLine}{pt(c) && ` · ${pt(c)}`}</p>
        {c.text && <div className="oracle"><CardText text={c.text} /></div>}
        {c.backFace && (
          <>
            <h2>{c.backFace.name}</h2>
            <p>{c.backFace.typeLine}{pt(c.backFace) && ` · ${pt(c.backFace)}`}</p>
            {c.backFace.text && <div className="oracle"><CardText text={c.backFace.text} /></div>}
          </>
        )}
        <p className="muted">
          {c.rarity}
          {c.tags.map((t) => (
            <span key={t}> · <Link href={`/search?q=${encodeURIComponent(`is:${t}`)}`}>{t}</Link></span>
          ))}
        </p>
        {Object.keys(scores).length > 0 && (
          <p className="card-traits">
            {TRAITS.map((t) => ({ t, s: cardScore100(scores, t.id, c.name) }))
              .filter(({ t, s }) => t.color || s[0] + s[1] > 0)
              .sort((x, y) => y.s[0] + y.s[1] - x.s[0] - x.s[1])
              .map(({ t, s: [main, side] }, i) => (
                <span key={t.id}>{i > 0 && " · "}<span className="muted">{t.name}</span> <b>{main}</b> <span className="muted">({side})</span></span>
              ))}
          </p>
        )}
        <Status c={c} />
        {related.length > 0 && (
          <p>Related: {related.map((r, i) => (
            <span key={r}>{i > 0 && ", "}<Link href={`/card/${encodeURIComponent(r)}`}>{r}</Link></span>
          ))}</p>
        )}
        {decks.length > 0 && (
          <>
            <h2>Decks that play this card</h2>
            <div className="deck-rows-list">
              {decks.map((d) => {
                const x = rowData.get(d.id);
                return <DeckRow key={d.id} id={d.id} name={d.name} owner={d.owner} origin={x?.origin} date={d.updatedAt.toLocaleDateString("en-US", { dateStyle: "medium" })} stars={d.stars} colors={x?.colors ?? []} art={x?.art ?? null} />;
              })}
            </div>
          </>
        )}
        {versions.length > 1 && (
          <details className="prev-versions">
            <summary><h2>Previous Versions</h2></summary>
            <div className="version-grid">
              {versions.slice(1).map((v) => (
                <div key={v.versionNo} className="version-card">
                  <CardArt name={`${c.name}, version ${v.versionNo}`} picture={v.picture} />
                  <b>Version {v.versionNo}</b>
                  <span className="muted">{v.validFrom}</span>
                </div>
              ))}
            </div>
          </details>
        )}
      </div>
    </div>
  );
}

function Status({ c }: { c: SiteCard }) {
  return c.status === "implemented" ? null : <p className="muted">Not playable online yet</p>;
}
