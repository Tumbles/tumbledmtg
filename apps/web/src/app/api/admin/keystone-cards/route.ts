import { loadDeckPreview } from "@/app/components/tournaments/deck-preview";
import { cardPictureUrl, findCard, keystoneKind } from "@/lib/cards";
import { moveKeystone, raiseKeystoneForDeck } from "@/lib/keystone";
import { body, playAction, str } from "@/lib/play-route";
import { PlayError } from "@/lib/play";

/**
 * An admin moves a card between the Keystone tiers ("move": card, tier, optional index in the tier; tier 1 takes it off the list) or
 * raises one to be a deck's keystone card ("raise": deck, card). Each call saves at once and returns the list above tier 1, with pictures.
 */
export async function POST(req: Request) {
  const b = await body(req);
  return playAction(async (db, me) => {
    const action = str(b.action);
    let list;
    if (action === "move") list = await moveKeystone(db, me, str(b.name), Number(b.tier), typeof b.index === "number" ? b.index : undefined);
    else if (action === "raise") {
      // Decks the admin may see; the server works out the stacks the way the deck's page shows them
      const preview = await loadDeckPreview(str(b.deckId), me, []);
      if (!preview) throw new PlayError("Deck not found.", 404);
      list = await raiseKeystoneForDeck(db, me, preview.groups, keystoneKind, str(b.name));
    } else throw new PlayError("Unknown action.", 400);
    return { list: list.map((e) => ({ ...e, pic: cardPictureUrl(findCard(e.name)?.picture) ?? null })) };
  });
}
