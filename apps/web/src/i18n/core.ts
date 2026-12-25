// Idioma de la web. Igual que en la app: el texto en inglés es la clave, `tr("Sign in")`.
// Los textos con variables usan llaves: `tr("Page {n}", { n })`. `pnpm i18n` comprueba que no falte ninguno.
import es from "./es.json";

export type Lang = "en" | "es";
export const COOKIE = "nexe_lang";

type Vars = Record<string, string | number>;
const fill = (text: string, vars?: Vars) =>
  vars ? text.replace(/\{(\w+)\}/g, (all, k: string) => String(vars[k] ?? all)) : text;

export function makeT(lang: Lang) {
  const locale = lang === "es" ? "es" : "en-US";
  const tr = (text: string, vars?: Vars) =>
    fill(lang === "es" ? (es as Record<string, string>)[text] ?? text : text, vars);
  /** Singular o plural según `n`. */
  const trn = (n: number, one: string, many: string) => tr(n === 1 ? one : many, { n: n.toLocaleString(locale) });
  return { lang, locale, tr, trn };
}
export type T = ReturnType<typeof makeT>;

/** Marca un texto que se traduce más tarde, al mostrarlo con `tr(variable)`. */
export const msg = (text: string) => text;
