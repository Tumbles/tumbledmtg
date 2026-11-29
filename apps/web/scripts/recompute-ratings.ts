/** Usage: pnpm ratings:recompute — rebuilds every rating from all rated matches (after changing settings in lib/glicko.ts). */
import { getDb } from "../src/db";
import { recomputeRatings } from "../src/lib/ratings";

await recomputeRatings(getDb());
console.log("Ratings rebuilt.");
process.exit(0);
