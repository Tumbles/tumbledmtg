"use client";
import { useEffect, useRef, useState } from "react";

/** A stack card's picture. A landscape picture of a split card is turned a quarter turn to fill the portrait slot. */
export function StackPic({ src, alt, split }: { src: string; alt: string; split?: boolean }) {
  const ref = useRef<HTMLImageElement>(null);
  const [turned, setTurned] = useState(false);
  const check = (img: HTMLImageElement) => setTurned(Boolean(split) && img.naturalWidth > img.naturalHeight);
  useEffect(() => {
    if (ref.current?.complete) check(ref.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, split]);
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={ref} src={src} alt={alt} className={turned ? "turned" : undefined} onLoad={(e) => check(e.currentTarget)} />;
}
