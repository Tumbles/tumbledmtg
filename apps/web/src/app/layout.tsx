import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import type { ReactNode } from "react";
import { AdminNavLink } from "./components/admin-nav-link";
import { BugReportButton } from "./components/bug-report-button";
import { LocalDeckOffer } from "./components/decks/local-decks";
import { PlayNotice } from "./components/play/play-notice";
import { ResultsMenu } from "./components/results-menu";
import { UserMenu } from "./components/user-menu";
import { VisitorBanner } from "./components/visitor-banner";
import { getDb } from "@/db";
import { BANNER_COOKIE } from "@/lib/banner-cookie";
import { currentUser } from "@/lib/session";
import { isAdmin } from "@/lib/tournaments";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.BETTER_AUTH_URL ?? "http://localhost:3000"),
  title: { default: "TumbledMTG", template: "%s · TumbledMTG" },
  description: "TumbledMTG: a custom Magic: The Gathering set and format.",
};

/** The header's Admin tab, last among the tabs: decided here on the server, so nobody else ever receives it. */
async function AdminTab() {
  const me = await currentUser();
  if (!me || !(await isAdmin(getDb(), me.id).catch(() => false))) return null;
  return (
    <>
      <span className="nav-sep" aria-hidden />
      <AdminNavLink />
    </>
  );
}

/** For signed-out visitors and guests who haven't closed it: decided here, so a closed banner never flashes in. */
async function Banner() {
  if ((await cookies()).get(BANNER_COOKIE) || (await currentUser())) return null;
  return <VisitorBanner />;
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <nav className="container nav">
            <Link href="/" className="brand"><img src="/logo.svg" alt="" className="brand-logo" />TumbledMTG</Link>
            <div className="nav-links">
            <span className="nav-sep" aria-hidden />
            <Link href="/search">Browse Cards</Link>
            <Link href="/decks">Browse Decks</Link>
            <span className="nav-sep" aria-hidden />
            <Link href="/play">Play Online</Link>
            <Link href="/build">Deckbuilder</Link>
            <span className="nav-sep" aria-hidden />
            <ResultsMenu />
            <Link href="/rules/standard">Info/Rules</Link>
            <AdminTab />
            </div>
            <span className="spacer" />
            <UserMenu />
          </nav>
        </header>
        <LocalDeckOffer />
        <PlayNotice />
        <main className="container"><Banner />{children}</main>
        <BugReportButton />
      </body>
    </html>
  );
}
