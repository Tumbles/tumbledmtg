"use client";
import { useEffect, useRef, useState } from "react";

/** A search tile's picture. A landscape picture (split, aftermath, fuse...) is turned a quarter turn to fill the portrait slot, and its tile gets the hover preview that shows it upright. */
export function SearchPic({ src, alt }: { src: string; alt: string }) {
  const ref = useRef<HTMLImageElement>(null);
  const [turned, setTurned] = useState(false);
  const check = (img: HTMLImageElement) => {
    const land = img.naturalWidth > img.naturalHeight;
    setTurned(land);
    const tile = img.closest<HTMLElement>(".tile");
    if (land && tile && !tile.dataset.name) {
      tile.dataset.name = alt;
      tile.dataset.pic = src;
    }
  };
  useEffect(() => {
    if (ref.current?.complete) check(ref.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);
  return (
    <div className="pic-slot">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img ref={ref} src={src} alt={alt} loading="lazy" className={turned ? "pic turned" : "pic"} onLoad={(e) => check(e.currentTarget)} />
    </div>
  );
}
