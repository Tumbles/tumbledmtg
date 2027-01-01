"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import "./visitor-banner.css";

/** Pages without the banner: the home and Play pages make the same offer already; the rest are sign-in, admin and game pages. */
const HIDDEN = /^\/($|(play|sign-in|sign-up|forgot-password|reset-password|onboarding|admin)(\/|$)|matches\/[^/]+\/(play|watch)(\/|$))/;

/** The invitation signed-out visitors and guests see at the top of a page. × is remembered in a cookie, which the layout reads. */
export function VisitorBanner() {
  const path = usePathname();
  const [closed, setClosed] = useState(false);
  if (closed || HIDDEN.test(path)) return null;
  const close = () => {
    document.cookie = "tbld_nobanner=1; path=/; max-age=31536000; samesite=lax";
    setClosed(true);
  };
  return (
    <aside className="visitor-banner">
      <span className="visitor-banner-emblems" aria-hidden>
        <img src="/rules/player-one-emblem.jpg" alt="" />
        <img src="/rules/player-two-emblem.jpg" alt="" />
      </span>
      <p><b>New here?</b> TumbledMTG is a custom Magic format that you can play in your browser.</p>
      <Link className="button" href="/play/tumblebot">Try out TumbledMTG vs TumbleBot</Link>
      <button type="button" className="visitor-banner-close" aria-label="Close" onClick={close}>×</button>
    </aside>
  );
}
