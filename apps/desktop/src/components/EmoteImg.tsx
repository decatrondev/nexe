import type { ImgHTMLAttributes } from "react";
import { emoteSrc } from "../lib/appearance";

/** Emote que respeta «Animar emotes». BTTV solo tiene versión fija de los animados, por eso el respaldo. */
export default function EmoteImg({ src, ...rest }: ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  return (
    <img
      {...rest}
      src={emoteSrc(src)}
      onError={(e) => {
        if (e.currentTarget.src !== src) e.currentTarget.src = src;
      }}
    />
  );
}
