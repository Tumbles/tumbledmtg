import { desc, eq } from "drizzle-orm";
import type { SiteCard } from "@tbld/cards";
import { decideVersion, gameHash, pictureSignature } from "@tbld/cards/versioning";
import type { Db } from "@/db";
import { basicArt, card, cardAlias, cardVersion } from "@/db/schema";

type Meta = Pick<typeof card.$inferSelect, "status" | "rarity" | "tags" | "related" | "isBasic">;
const sameMeta = (row: Meta, meta: Meta) =>
  row.status === meta.status && row.rarity === meta.rarity && row.isBasic === meta.isBasic &&
  JSON.stringify(row.tags) === JSON.stringify(meta.tags) && JSON.stringify(row.related) === JSON.stringify(meta.related);

/** A picture file name without its extension, to compare "TBLD Island37.jpg" with "TBLD Island37.png". */
const stem = (file: string) => file.replace(/\.[a-z0-9]+$/i, "");

export interface ImportOptions {
  /** Date the snapshot was made (YYYY-MM-DD): today for the current files, the commit date for a backfill. */
  date: string;
  source: "import" | "backfill";
  /** { oldName: newName }. Without an entry, a renamed card starts a new history. */
  renames?: Record<string, string>;
  /**
   * The card names this import may change (a card patch's cards). When given, a card outside it that would get a new
   * version, or be added, stops the import and nothing is written (the website's card list is the master copy).
   */
  allow?: ReadonlySet<string>;
}

export interface ImportResult {
  newCards: number;
  newVersions: number;
  unchanged: number;
  renamed: number;
}

/**
 * Applies one snapshot of the card pool. A card whose game fields or picture differ from its latest
 * stored version gets a new version dated `opts.date`. Old versions are never changed.
 * Backfill: call once per historical snapshot, oldest first, on an empty database; then import the current files.
 */
export async function importCards(db: Db, cards: readonly SiteCard[], opts: ImportOptions): Promise<ImportResult> {
  const result: ImportResult = { newCards: 0, newVersions: 0, unchanged: 0, renamed: 0 };

  await db.transaction(async (tx) => {
    const rows = await tx.select().from(card);
    const byName = new Map(rows.map((r) => [r.name, r]));

    for (const [oldName, newName] of Object.entries(opts.renames ?? {})) {
      const row = byName.get(oldName);
      if (!row || byName.has(newName)) continue;
      await tx.update(card).set({ name: newName }).where(eq(card.id, row.id));
      await tx.insert(cardAlias).values({ name: oldName, cardId: row.id }).onConflictDoNothing();
      byName.delete(oldName);
      byName.set(newName, { ...row, name: newName });
      result.renamed++;
    }

    const latestRows = await tx
      .selectDistinctOn([cardVersion.cardId])
      .from(cardVersion)
      .orderBy(cardVersion.cardId, desc(cardVersion.versionNo));
    const latest = new Map(latestRows.map((v) => [v.cardId, v]));

    for (const c of cards) {
      const meta = {
        status: c.status,
        rarity: c.rarity,
        tags: c.tags,
        related: c.related,
        isBasic: c.supertypes.includes("Basic"),
        updatedAt: new Date(),
      };
      let row = byName.get(c.name);
      const prev = row ? latest.get(row.id) : undefined;
      const decision = decideVersion(prev, c);
      if (opts.allow && decision !== "unchanged" && !opts.allow.has(c.name.toLowerCase())) {
        throw new Error(`STOPPED, nothing was written: ${c.name} is not in this card patch but would ${decision === "new-card" ? "be added" : "change"}.`);
      }

      if (!row) {
        const [created] = await tx.insert(card).values({ name: c.name, ...meta }).returning();
        row = created!;
        byName.set(c.name, row);
        result.newCards++;
      } else if (!sameMeta(row, meta)) {
        // Only a card whose status, rarity, tags or related list changed is written: the importer runs over a tunnel to the
        // server (about 80 ms a statement), so updating all ~2,650 cards on every import took minutes.
        await tx.update(card).set(meta).where(eq(card.id, row.id));
      }

      if (decision === "unchanged") {
        result.unchanged++;
      } else {
        await tx.insert(cardVersion).values({
          cardId: row.id,
          versionNo: (prev?.versionNo ?? 0) + 1,
          data: c,
          gameHash: gameHash(c),
          pictureSignature: pictureSignature(c),
          validFrom: opts.date,
          source: opts.source,
        });
        if (decision === "new-version") result.newVersions++;
      }

      if (c.basicVersions?.length) {
        const have = await tx.select().from(basicArt).where(eq(basicArt.cardId, row.id));
        const seen = new Set(have.map((a) => a.picture));
        const byFile = new Map(have.map((a) => [stem(a.pictureFile), a]));
        let artNo = have.reduce((m, a) => Math.max(m, a.artNo), 0);
        for (const v of c.basicVersions) {
          // Two art numbers can share one picture; the first keeps it
          if (seen.has(v.picture)) continue;
          // A changed picture under an existing file name ("TBLD Island37") replaces that numbered version's picture
          const existing = byFile.get(stem(v.pictureFile));
          if (existing) {
            seen.add(v.picture);
            await tx.update(basicArt).set({ picture: v.picture }).where(eq(basicArt.id, existing.id));
            continue;
          }
          seen.add(v.picture);
          await tx.insert(basicArt).values({ cardId: row.id, artNo: ++artNo, picture: v.picture, pictureFile: v.pictureFile });
        }
      }
    }
  });

  return result;
}
