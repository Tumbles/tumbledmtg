import type { Metadata } from "next";
import { leagueMonth } from "@/lib/leagues";
import { LeaguePage } from "./league-page";

export const metadata: Metadata = { title: "League" };
export const dynamic = "force-dynamic";

export default async function CurrentLeague({ searchParams }: { searchParams: Promise<{ sort?: string }> }) {
  const { sort } = await searchParams;
  return <LeaguePage month={leagueMonth()} sort={sort} />;
}
