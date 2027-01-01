/** Remembers that a visitor closed the "New here?" banner. The server sets it (Safari drops script-set cookies after 7 days). */
export const BANNER_COOKIE = "tbld_nobanner";
/** 400 days, the longest a browser keeps a cookie; every visit sets it again (proxy.ts), so it stays for anyone who still comes. */
export const BANNER_COOKIE_OPTIONS = { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 34_560_000 } as const;
