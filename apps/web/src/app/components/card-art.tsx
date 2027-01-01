import { bigPicture } from "@/lib/art";
import { cardPictureUrl } from "@/lib/cards";

/** The card's picture, or the plain name when it has none yet. */
export function CardArt({ name, picture, big = false }: { name: string; picture: string | null; big?: boolean }) {
  const normal = cardPictureUrl(picture);
  const src = big ? bigPicture(picture, normal) : normal;
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img className="pic" src={src} alt={name} loading="lazy" /> : <div className="nopic">{name}</div>;
}
