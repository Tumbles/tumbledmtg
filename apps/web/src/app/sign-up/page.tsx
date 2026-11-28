import { SignUpForm } from "../components/auth-forms";
export const metadata = { title: "Sign up" };
export default function Page() {
  return <SignUpForm discord={Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET)} />;
}
