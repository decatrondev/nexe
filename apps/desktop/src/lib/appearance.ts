// Preferencias de Apariencia. Se guardan en localStorage y se aplican sobre <html>;
// el CSS de index.css hace el resto, así no hay que volver a dibujar los mensajes.

export function applyAppearance() {
  const root = document.documentElement;
  const get = (k: string) => localStorage.getItem(`nexe:${k}`);
  const size = Number(get("chatFontSize")) || 14;
  root.style.setProperty("--chat-font", `${size / 16}rem`);
  root.toggleAttribute("data-compact", get("compactMode") === "true");
  root.toggleAttribute("data-no-avatars", get("showAvatars") === "false");
  root.toggleAttribute("data-no-previews", get("showLinkPreviews") === "false");
}

export const emotesAnimated = () => localStorage.getItem("nexe:animateEmotes") !== "false";

/** Dirección de la versión fija de un emote. Puede no existir: usarla con `EmoteImg`, que vuelve a la original. */
export function emoteSrc(url: string): string {
  if (emotesAnimated()) return url;
  if (url.includes("static-cdn.jtvnw.net/emoticons/v2/")) return url.replace("/default/", "/static/");
  if (url.includes("cdn.7tv.app/emote/")) return url.replace(/\/(\dx)\.(webp|avif|gif)$/, "/$1_static.$2");
  if (url.includes("cdn.betterttv.net/emote/")) return url.replace(/\/emote\/([^/]+)\/(\dx)(\.\w+)?$/, "/emote/$1/static/$2.webp");
  return url;
}

/** Escala de la interfaz: en pantallas muy anchas la letra base es mayor. */
export const uiScale = () => parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1;

applyAppearance();
window.addEventListener("nexe:appearance-change", applyAppearance);
