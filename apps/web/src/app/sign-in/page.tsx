import { SignInForm } from "../components/auth-forms";
export const metadata = { title: "Sign in" };
export default function Page() {
  return <SignInForm discord={Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET)} />;
}
