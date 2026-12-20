import { body, playAction, str } from "@/lib/play-route";
import { saveTemplate } from "@/lib/tournaments";

/** An organiser creates (no `id`) or changes a weekly template. `active: false` stops it. */
export async function POST(req: Request) {
  const b = await body(req);
  return playAction(async (db, me) => ({
    id: await saveTemplate(db, me, str(b.id) || null, {
      name: str(b.name), description: typeof b.description === "string" ? b.description.slice(0, 4000) : "", format: str(b.format) || "standard",
      weekday: Number(b.weekday), time: str(b.time), active: b.active !== false, botMin: Number(b.botMin) || 0, botFill: str(b.botFill) || "none",
    }),
  }));
}
