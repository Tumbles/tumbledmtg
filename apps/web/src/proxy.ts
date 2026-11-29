import { NextResponse, type NextRequest } from "next/server";
import { legacyRedirect } from "@/lib/legacy-urls";

export function proxy(req: NextRequest) {
  const target = legacyRedirect(req.nextUrl.pathname);
  return target ? NextResponse.redirect(new URL(target, req.url), 308) : NextResponse.next();
}

export const config = {
  matcher: ["/(card=.*|decklist=.*|search=.*|standardrules|duplexrules|advancedsearch|signup|settings|logout)"],
};
