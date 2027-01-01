import { NextResponse, type NextRequest } from "next/server";
import { BANNER_COOKIE, BANNER_COOKIE_OPTIONS } from "@/lib/banner-cookie";
import { legacyRedirect } from "@/lib/legacy-urls";

export function proxy(req: NextRequest) {
  const target = legacyRedirect(req.nextUrl.pathname);
  const res = target ? NextResponse.redirect(new URL(target, req.url), 308) : NextResponse.next();
  // A closed banner stays closed: its cookie starts over on every page visited
  if (req.cookies.has(BANNER_COOKIE)) res.cookies.set(BANNER_COOKIE, "1", BANNER_COOKIE_OPTIONS);
  return res;
}

export const config = {
  matcher: [
    "/(card=.*|decklist=.*|search=.*|standardrules|duplexrules|advancedsearch|signup|settings|logout)",
    // Pages only (no files or API calls), and only for someone who has closed the banner
    { source: "/((?!api/|_next/|.*\\.).*)", has: [{ type: "cookie", key: "tbld_nobanner" }] },
  ],
};
