import Link from "next/link";
import type { Row, SectionState } from "@tbld/rules";
import { layoutStacks } from "@/lib/stack-layout";
import { cardPictureUrl } from "@/lib/cards";
import { HoverArea } from "../hover";
import { StackPic } from "./stack-pic";

export interface StackCard {
  key: string;
  name: string;
  /** Picture URL, or null when the card has none. */
  pic: string | null;
  /** Shown over the picture, e.g. "Old version · Mar 2022". */
  note?: string;
  bad?: boolean;
  /** A split card: its landscape picture is turned sideways in the stack. */
  split?: boolean;
  /** Back face picture of a double-faced card. */
  back?: string | null;
}

/** Back face picture of a card that really has one (a double-faced card), else null: adventures and other single-faced cards give null. */
export function realBack(c: { layout: string; picture: string | null; backFace?: { name: string; picture: string | null } | null }): string | null {
  const b = c.backFace;
  if (c.layout !== "double-faced" || !b?.picture || b.picture === c.picture) return null;
  return cardPictureUrl(b.picture) ?? null;
}

export interface StackGroup {
  name: string;
  cards: StackCard[];
}

// Nominal pixel sizes for the column arrangement only; the picture sizes are fluid in CSS (.stack-card in globals.css), in the same proportions
const WIDTH = 196;
const CARD = Math.round((WIDTH * 7) / 5);
const STRIP = 28;
const HEAD = 34;

/** A deck section as stacks of overlapping cards, one per category, arranged in up to 4 columns. A hovered card is raised above the rest of its stack. */
export function DeckStacks({ groups }: { groups: StackGroup[] }) {
  const cols = layoutStacks(groups, { columns: 4, card: CARD, strip: STRIP, heading: HEAD });
  return (
    <HoverArea className="stacks">
      {cols.map((col, i) => (
        <div key={i} className="stack-col">
          {col.map((p) => (
            <div key={`${p.name}:${p.cards[0]!.key}`} className="stack">
              <div className="stack-head">{p.first ? `${p.name} (${p.total})` : `${p.name} (continued)`}</div>
              <div className="stack-cards" style={{ "--n": p.cards.length } as React.CSSProperties}>
                {p.cards.map((c, j) => (
                  <Link key={c.key} href={`/card/${encodeURIComponent(c.name)}`} className={["stack-card", c.bad && "bad", j === p.cards.length - 1 && "top"].filter(Boolean).join(" ")} style={{ "--i": j } as React.CSSProperties} title={c.name} {...((c.split || c.back) && c.pic ? { "data-name": c.name, "data-pic": c.pic, "data-pic2": c.back ?? undefined, "data-note": c.note } : {})}>
                    <span className="hit" />
                    {c.pic ? (
                      <StackPic src={c.pic} alt={c.name} split={c.split} />
                    ) : (
                      <span className="nopic">{c.name}</span>
                    )}
                    {c.note && <span className="watermark">{c.note}</span>}
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
      ))}
    </HoverArea>
  );
}

/**
 * A section's categories as stack groups, one card per copy (basic lands one per copy of each art). Cards in no category form a group named `looseName`.
 * `info` gives a row's picture, and the note and flag of its copies.
 */
export function sectionGroups(sec: SectionState, looseName: string, info: (row: Row, art: string | null | undefined) => Omit<StackCard, "key" | "name">): StackGroup[] {
  const cards = (rows: Row[]) =>
    rows.flatMap((r) => {
      const copies = r.arts ? r.arts.flatMap((a) => Array.from({ length: a.count }, () => a.art)) : Array.from({ length: r.count }, () => undefined);
      return copies.map((art, i) => ({ key: `${r.id}:${i}`, name: r.name, ...info(r, art) }));
    });
  return landsLast([{ name: looseName, cards: cards(sec.loose) }, ...sec.categories.map((c) => ({ name: c.name, cards: cards(c.rows) }))].filter((g) => g.cards.length));
}

/** A category named "Lands" is shown after all the others. */
export const landsLast = <T extends { name: string }>(groups: T[]): T[] => [...groups.filter((g) => g.name !== "Lands"), ...groups.filter((g) => g.name === "Lands")];
