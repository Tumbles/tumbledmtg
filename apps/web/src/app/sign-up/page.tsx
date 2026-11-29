import { SignUpForm } from "../components/auth-forms";
import { safeNext } from "@/lib/safe-next";
export const metadata = { title: "Sign up" };
export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  return <SignUpForm discord={Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET)} next={next} />;
}
