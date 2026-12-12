import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cardsFileSchema, type SiteCard } from "@tbld/cards";
import fixture from "@tbld/cards/fixture";
import { closeTestDb, resetTestDb } from "@/test/db";

const url = process.env.TEST_DATABASE_URL;
const clone = (c: SiteCard[]) => structuredClone(c);
const base = cardsFileSchema.parse(fixture).cards;

describe.skipIf(!url)("importCards (needs TEST_DATABASE_URL)", () => {
  let db: Awaited<ReturnType<typeof resetTestDb>>;
  let s: typeof import("@/db/schema");
  let importCards: typeof import("./card-import").importCards;

  beforeAll(async () => {
    db = await resetTestDb();
    s = await import("@/db/schema");
    ({ importCards } = await import("./card-import"));
  });
  afterAll(closeTestDb);

  it("creates cards with one version each", async () => {
    const r = await importCards(db, base, { date: "2026-01-01", source: "import" });
    expect(r).toEqual({ newCards: 24, newVersions: 0, unchanged: 0, renamed: 0 });
    const versions = await db.select().from(s.cardVersion);
    expect(versions).toHaveLength(24);
    expect(versions.every((v) => v.versionNo === 1 && v.validFrom === "2026-01-01")).toBe(true);
  });

  it("an identical snapshot changes nothing, a metadata-only change makes no version", async () => {
    const cards = clone(base);
    cards[0]!.status = "placeholder";
    cards[0]!.tags = ["x"];
    const r = await importCards(db, cards, { date: "2026-02-01", source: "import" });
    expect(r).toMatchObject({ newCards: 0, newVersions: 0, unchanged: 24 });
    const [row] = await db.select().from(s.card).where(eq(s.card.name, cards[0]!.name));
    expect(row).toMatchObject({ status: "placeholder", tags: ["x"] });
  });

  it("a text or picture change makes a dated new version; old one is kept", async () => {
    const cards = clone(base);
    cards[1]!.text = "Trample, haste";
    cards[2]!.picture = "a".repeat(64);
    cards[2]!.pictureFile = "x.png";
    const r = await importCards(db, cards, { date: "2026-03-01", source: "import" });
    expect(r.newVersions).toBe(2);
    const [row] = await db.select().from(s.card).where(eq(s.card.name, cards[1]!.name));
    const versions = await db.select().from(s.cardVersion).where(eq(s.cardVersion.cardId, row!.id)).orderBy(s.cardVersion.versionNo);
    expect(versions.map((v) => [v.versionNo, v.validFrom, v.data.text])).toEqual([
      [1, "2026-01-01", "Trample"],
      [2, "2026-03-01", "Trample, haste"],
    ]);
  });

  it("a rename with a hint keeps history; without one it starts a new card", async () => {
    const cards = clone(base);
    cards[3]!.name = "Test Elf Renamed";
    cards[4]!.name = "Test Counter Unhinted";
    const r = await importCards(db, cards, { date: "2026-04-01", source: "import", renames: { "Test Elf": "Test Elf Renamed" } });
    expect(r).toMatchObject({ renamed: 1, newCards: 1 });
    const [row] = await db.select().from(s.card).where(eq(s.card.name, "Test Elf Renamed"));
    const versions = await db.select().from(s.cardVersion).where(eq(s.cardVersion.cardId, row!.id));
    expect(versions).toHaveLength(1);
    const alias = await db.select().from(s.cardAlias);
    expect(alias).toEqual([{ name: "Test Elf", cardId: row!.id }]);
  });

  it("basic land art versions accumulate without duplicates", async () => {
    const cards = clone(base);
    const forest = cards.find((c) => c.name === "Test Forest")!;
    forest.basicVersions = [
      { picture: "1".repeat(64), pictureFile: "f1.png" },
      { picture: "2".repeat(64), pictureFile: "f2.png" },
    ];
    await importCards(db, cards, { date: "2026-05-01", source: "import" });
    forest.basicVersions.push({ picture: "3".repeat(64), pictureFile: "f3.png" });
    await importCards(db, cards, { date: "2026-05-02", source: "import" });
    const [row] = await db.select().from(s.card).where(eq(s.card.name, "Test Forest"));
    const art = await db.select().from(s.basicArt).where(eq(s.basicArt.cardId, row!.id)).orderBy(s.basicArt.artNo);
    // The fixture's own 3 arts came with the first import.
    expect(art.map((a) => a.artNo)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("a changed basic land picture replaces its numbered version instead of adding one", async () => {
    const cards = clone(base);
    const forest = cards.find((c) => c.name === "Test Forest")!;
    forest.basicVersions = [{ picture: "1".repeat(64), pictureFile: "TBLD Forest9.jpg" }];
    await importCards(db, cards, { date: "2026-05-01", source: "import" });
    forest.basicVersions = [{ picture: "9".repeat(64), pictureFile: "TBLD Forest9.png" }];
    await importCards(db, cards, { date: "2026-05-02", source: "import" });
    const [row] = await db.select().from(s.card).where(eq(s.card.name, "Test Forest"));
    const art = await db.select().from(s.basicArt).where(eq(s.basicArt.cardId, row!.id));
    const nine = art.filter((a) => a.pictureFile.startsWith("TBLD Forest9"));
    expect(nine).toHaveLength(1);
    expect(nine[0]!.picture).toBe("9".repeat(64));
  });
});
