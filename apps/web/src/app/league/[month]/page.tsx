import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { isMonth, leagueMonth, monthLabel } from "@/lib/leagues";
import { LeaguePage } from "../league-page";

export const dynamic = "force-dynamic";
type Params = Promise<{ month: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { month } = await params;
  return { title: isMonth(month) ? `League ${monthLabel(month)}` : "League" };
}

export default async function PastLeague({ params, searchParams }: { params: Params; searchParams: Promise<{ sort?: string }> }) {
  const { month } = await params;
  const { sort } = await searchParams;
  if (!isMonth(month)) notFound();
  if (month === leagueMonth()) redirect("/league");
  return <LeaguePage month={month} sort={sort} />;
}
