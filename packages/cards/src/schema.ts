import { z } from "zod";

export const COLORS = ["W", "U", "B", "R", "G"] as const;
export type Color = (typeof COLORS)[number];

/** Result of the in-game verify check, from TbldPool. Only "implemented" cards are playable online. */
export const ONLINE_STATUSES = ["implemented", "scripted", "placeholder", "blocked"] as const;
export type OnlineStatus = (typeof ONLINE_STATUSES)[number];

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);

export const cardFaceSchema = z.object({
  name: z.string().min(1),
  cost: z.string(),
  typeLine: z.string(),
  power: z.string().nullable(),
  toughness: z.string().nullable(),
  text: z.string(),
  /** SHA-256 of the picture file; null = no picture yet. */
  picture: sha256.nullable(),
  pictureFile: z.string().nullable(),
});
export type CardFace = z.infer<typeof cardFaceSchema>;

export const basicVersionSchema = z.object({
  picture: sha256,
  pictureFile: z.string(),
});
export type BasicVersion = z.infer<typeof basicVersionSchema>;

export const siteCardSchema = z.object({
  name: z.string().min(1),
  cost: z.string(),
  manaValue: z.number().int().min(0),
  /** Colours as a set, in WUBRG order. Colourless = []. Hybrid cards list both colours. */
  colors: z.array(z.enum(COLORS)),
  typeLine: z.string(),
  supertypes: z.array(z.string()),
  types: z.array(z.string()),
  subtypes: z.array(z.string()),
  /** "*" and other non-numeric values are allowed. */
  power: z.string().nullable(),
  toughness: z.string().nullable(),
  text: z.string(),
  rarity: z.string(),
  tags: z.array(z.string()),
  layout: z.string(),
  backFace: cardFaceSchema.nullable(),
  /** Names of related tokens. */
  related: z.array(z.string()),
  /** Tokens this card creates, with their pictures. */
  tokens: z.array(cardFaceSchema).optional(),
  status: z.enum(ONLINE_STATUSES),
  picture: sha256.nullable(),
  pictureFile: z.string().nullable(),
  /** Basic lands only: every art version. `picture` is the default one. */
  basicVersions: z.array(basicVersionSchema).optional(),
});
export type SiteCard = z.infer<typeof siteCardSchema>;

/** The file written by `TbldPool export-site`. */
export const cardsFileSchema = z.object({
  schemaVersion: z.literal(1),
  generatedAt: z.string(),
  cards: z.array(siteCardSchema),
  /** Mana cost of each castable back side, by the card's front name. Kept outside `cards`: it is not part of a card's text or versions. */
  backCosts: z.record(z.string(), z.string()).optional(),
});
export type CardsFile = z.infer<typeof cardsFileSchema>;
