import type { Metadata } from "next";
import { leagueMonth } from "@/lib/leagues";
import { LeaguePage } from "./league-page";

export const metadata: Metadata = { title: "League" };
export const dynamic = "force-dynamic";

export default function CurrentLeague() {
  return <LeaguePage month={leagueMonth()} />;
}
