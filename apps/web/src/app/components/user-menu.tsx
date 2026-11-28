"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { authClient } from "@/lib/auth-client";

export function UserMenu() {
  const { data, isPending } = authClient.useSession();
  const router = useRouter();
  const path = usePathname();
  const user = data?.user;
  const needsUsername = Boolean(user && !user.username);

  useEffect(() => {
    if (needsUsername && path !== "/onboarding") router.replace("/onboarding");
  }, [needsUsername, path, router]);

  if (isPending) return null;
  if (!user) {
    return (
      <>
        <Link href="/sign-in">Sign in</Link>
        <Link href="/sign-up">Sign up</Link>
      </>
    );
  }
  return <Link href="/account">{user.displayUsername || user.username || user.name}</Link>;
}
