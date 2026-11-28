import { AccountPanel } from "../components/auth-forms";
export const metadata = { title: "Account" };
export default function Page() {
  return <AccountPanel discord={Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET)} />;
}
