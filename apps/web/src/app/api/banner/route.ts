import { NextResponse } from "next/server";
import { BANNER_COOKIE, BANNER_COOKIE_OPTIONS } from "@/lib/banner-cookie";

/** The banner's × button. */
export function POST() {
  const res = new NextResponse(null, { status: 204 });
  res.cookies.set(BANNER_COOKIE, "1", BANNER_COOKIE_OPTIONS);
  return res;
}
