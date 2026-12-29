import { z } from "zod";
import { FORMATS } from "./formats";

/**
 * One line of a stored deck version. A section holds at most one row per card; a basic land's row
 * is stored as one entry per art, in the row's art order, all with the row's position.
 */
export const storedEntrySchema = z.object({
  name: z.string().min(1).max(200),
  count: z.number().int().min(1).max(999),
  section: z.string().min(1).max(20),
  /** Index into `categories[section]`; null = not in a category. */
  category: z.number().int().min(0).nullable(),
  /** Order within its category, or within the uncategorised cards. */
  position: z.number().int().min(0),
  /** Basic lands: SHA-256 of the chosen art's picture. */
  art: z.string().regex(/^[0-9a-f]{64}$/).nullable().optional(),
  /** Filled in by the server on save. Null when the name matches no stored card. */
  cardId: z.number().int().nullable().optional(),
  cardVersionId: z.number().int().nullable().optional(),
  basicArtId: z.number().int().nullable().optional(),
});
export type StoredEntry = z.infer<typeof storedEntrySchema>;

export const deckListSchema = z.object({
  /** Ordered category names per section, including empty categories. */
  categories: z.record(z.string(), z.array(z.string().max(60)).max(50)),
  entries: z.array(storedEntrySchema).max(1000),
  /**
   * Cards the owner lowered to 0 copies and keeps in the builder. They are not part of the deck, so they are kept apart from
   * `entries`: nothing that counts, plays or publishes a list reads them.
   */
  placeholders: z.array(storedEntrySchema.extend({ count: z.literal(0) })).max(1000).optional(),
});
export type DeckList = z.infer<typeof deckListSchema>;

export const VISIBILITIES = ["private", "unlisted", "public"] as const;
export type Visibility = (typeof VISIBILITIES)[number];

const formatId = z.string().refine((id) => id in FORMATS, "unknown format");

/** What the builder sends on Save. */
export const deckInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  format: formatId,
  visibility: z.enum(VISIBILITIES),
  description: z.string().max(5000),
  list: deckListSchema,
});
export type DeckInput = z.infer<typeof deckInputSchema>;

export const autosaveInputSchema = z.object({
  deckId: z.string().max(40).nullable(),
  name: z.string().max(100),
  format: formatId,
  list: deckListSchema,
});
export type AutosaveInput = z.infer<typeof autosaveInputSchema>;

/** Number label of a basic land art, from its picture file ("TBLD Plains 32.png" → "32"). */
export function artLabel(pictureFile: string | null | undefined, index: number): string {
  const m = pictureFile?.match(/(\d+)\.[a-z]+$/i);
  return m ? m[1]! : String(index + 1).padStart(2, "0");
}
