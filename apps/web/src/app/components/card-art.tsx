import { cardPictureUrl } from "@/lib/cards";

/** The card's picture, or the plain name when it has none yet. */
export function CardArt({ name, picture }: { name: string; picture: string | null }) {
  const src = cardPictureUrl(picture);
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img className="pic" src={src} alt={name} loading="lazy" /> : <div className="nopic">{name}</div>;
}
