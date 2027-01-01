import { sql } from "drizzle-orm";
import type { Db } from "@/db";
import type { SideScores } from "./card-filters";

/**
 * Every card's sideboard score, by lower-case name, from the sideboards of published lists (any version of the card).
 * A copy counts 50 in a list with stars; otherwise 10 in a list a tournament or league published (or an old-site list
 * attached to a tournament), and 1 in any other.
 */
export async function sideScores(db: Db): Promise<SideScores> {
  const { rows } = await db.execute<{ name: string; score: number }>(sql`
    select lower(c.name) as name, sum((e->>'count')::int * case
      when d.stars > 0 then 50
      when d.event_key is not null or (d.legacy_id is not null and exists (select 1 from tournament_player p where p.deck_id = d.id)) then 10
      else 1
    end)::int as score
    from deck d
    join deck_version v on v.id = d.current_version_id
    cross join lateral jsonb_array_elements(v.entries) e
    join card c on c.id = (e->>'cardId')::int
    where d.published and d.visibility = 'public' and d.deleted_at is null and e->>'section' = 'side'
    group by 1`);
  return Object.fromEntries(rows.map((r) => [r.name, r.score]));
}
