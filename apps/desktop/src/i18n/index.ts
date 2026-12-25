// Idioma de la app. El texto en inglés es la clave: `tr("Add Friend")`.
// Los textos con variables usan llaves: `tr("Hello {name}", { name })`.
// El validador (`pnpm i18n`) comprueba que todo lo que se muestra tenga traducción.
import { uiLabels } from "@nexe/ui";
import es from "./es.json";
import serverEs from "./server-es.json";

export type Lang = "en" | "es";
export const LANGUAGES: { id: Lang; label: string }[] = [
  { id: "es", label: "Español" },
  { id: "en", label: "English" },
];
const KEY = "nexe:lang";

function detect(): Lang {
  const saved = localStorage.getItem(KEY);
  if (saved === "es" || saved === "en") return saved;
  return navigator.language.toLowerCase().startsWith("es") ? "es" : "en";
}

export const lang: Lang = detect();
document.documentElement.lang = lang;

/** Hay textos que se calculan al cargar cada módulo, por eso se recarga la ventana. */
export function setLang(next: Lang) {
  localStorage.setItem(KEY, next);
  window.location.reload();
}

/** Para fechas y números. Respeta la variante regional del sistema si es del mismo idioma. */
export const locale = navigator.language.toLowerCase().startsWith(lang) ? navigator.language : lang;

type Vars = Record<string, string | number>;
const fill = (text: string, vars?: Vars) =>
  vars ? text.replace(/\{(\w+)\}/g, (all, k: string) => String(vars[k] ?? all)) : text;

export function tr(text: string, vars?: Vars): string {
  return fill(lang === "es" ? (es as Record<string, string>)[text] ?? text : text, vars);
}

/** Singular o plural según `n`. */
export function trn(n: number, one: string, many: string): string {
  return tr(n === 1 ? one : many, { n: n.toLocaleString(locale) });
}

/** Mensaje de un error para mostrarlo. Los del servidor llegan en inglés. */
export function errorText(err: unknown, fallback: string): string {
  if (!(err instanceof Error) || !err.message) return fallback;
  if (lang === "en") return err.message.charAt(0).toUpperCase() + err.message.slice(1);
  const all = { ...(es as Record<string, string>), ...(serverEs as Record<string, string>) };
  // Los números del mensaje («please wait 30 seconds») pasan como variable.
  const numbers = err.message.match(/\d+/g) ?? [];
  const pattern = err.message.replace(/\d+/, "{n}");
  const last = err.message.split(": ").pop() ?? "";
  return all[err.message] ?? (all[pattern] && fill(all[pattern], { n: numbers[0] ?? "" })) ?? all[last] ?? fallback;
}

Object.assign(uiLabels, {
  confirm: tr("Confirm"),
  cancel: tr("Cancel"),
  type: tr("Type"),
  toConfirm: tr("to confirm:"),
  select: tr("Select..."),
  customColor: tr("Custom color"),
});
