import { cache } from "react";
import { cookies, headers } from "next/headers";
import { COOKIE, makeT, type Lang } from "./core";

/** El idioma elegido o, si no se eligió, el primero del navegador que tengamos. */
async function detect(): Promise<Lang> {
  const saved = (await cookies()).get(COOKIE)?.value;
  if (saved === "es" || saved === "en") return saved;
  for (const part of ((await headers()).get("accept-language") ?? "").toLowerCase().split(",")) {
    const lang = part.trim().slice(0, 2);
    if (lang === "es" || lang === "en") return lang;
  }
  return "en";
}

export const getT = cache(async () => makeT(await detect()));
