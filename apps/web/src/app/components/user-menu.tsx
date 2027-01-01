"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { Avatar } from "./avatar";
import { authClient } from "@/lib/auth-client";

export function UserMenu() {
  const { data, isPending } = authClient.useSession();
  const router = useRouter();
  const path = usePathname();
  const user = data?.user;
  const needsUsername = Boolean(user && !user.username);

  useEffect(() => {
    if (needsUsername && path !== "/onboarding") {
      const asked = path + window.location.search;
      router.replace(asked === "/" ? "/onboarding" : `/onboarding?next=${encodeURIComponent(asked)}`);
    }
  }, [needsUsername, path, router]);

  if (isPending) return null;
  if (!user) {
    return <Link href="/sign-in">Sign in</Link>;
  }
  return (
    <Link href="/account" className="player-link">
      <Avatar username={user.username} size={24} />
      {user.displayUsername || user.username || user.name}
    </Link>
  );
}
