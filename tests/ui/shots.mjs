#!/usr/bin/env node
// Capturas de la app real contra el laboratorio, con datos de todos los casos.
//
//   infra/scripts/lab.sh start
//   (cd apps/desktop && VITE_NEXE_API_URL=http://127.0.0.1:13037 VITE_NEXE_WS_URL=ws://127.0.0.1:18090/ws \
//      npx vite build --outDir ../../target/lab/app --emptyOutDir)
//   node tests/ui/shots.mjs [carpeta]        SIZES=hd,4k LANGS=es,en ONLY=ajustes limitan qué se captura
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { chromium } from "playwright";
import { sql } from "../psql.mjs";

const root = new URL("../../", import.meta.url).pathname;
const out = process.argv[2] ?? join(root, "target/lab/shots");
const app = join(root, "target/lab/app");
const API = "http://127.0.0.1:13037";
const ORIGIN = "http://localhost:1420"; // lo atiende este script; no abre ningún puerto
mkdirSync(out, { recursive: true });

const run = randomBytes(3).toString("hex");
const newIp = () => `2001:db8::${randomBytes(2).toString("hex")}:${randomBytes(2).toString("hex")}`;
const redis = (...a) => execFileSync("redis-cli", ["-p", "16379", ...a]);

async function call(who, method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: { "X-Real-IP": who?.ip ?? newIp(), "Content-Type": "application/json", ...(who && { Authorization: `Bearer ${who.token}` }) },
    body: body && JSON.stringify(body),
  });
  const raw = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${raw}`);
  const v = raw ? JSON.parse(raw) : null;
  return v?.data ?? v;
}

async function person(name) {
  const username = `${name}_${run}`;
  const email = `${username}@example.com`;
  sql(`INSERT INTO users (username,email,password_hash,email_verified) VALUES ('${username}','${email}',crypt('Clave-de-prueba-1',gen_salt('bf',4)),true);
       INSERT INTO profiles (user_id) SELECT id FROM users WHERE email='${email}' ON CONFLICT DO NOTHING;`);
  const s = await call(null, "POST", "/auth/login", { email, password: "Clave-de-prueba-1" });
  return { ...s.user, token: s.accessToken, session: s, ip: newIp() };
}

// --- Datos: un servidor con gente en todos los estados ---
const me = await person("deca");
const guild = await call(me, "POST", "/guilds", { name: "Comunidad de prueba", description: "", isStreamerServer: false });
const role = await call(me, "POST", `/guilds/${guild.id}/roles`, { name: "Moderadores del canal con nombre largo", color: "#f59e0b", permissions: 0 });
await call(me, "PATCH", `/roles/${role.id}`, { guildId: guild.id, hoisted: true });
const channels = await call(me, "GET", `/guilds/${guild.id}/channels`);
const text = channels.find((c) => c.type === "text") ?? (await call(me, "POST", `/guilds/${guild.id}/channels`, { name: "general", type: "text" }));
await call(me, "POST", `/guilds/${guild.id}/channels`, { name: "un-canal-con-un-nombre-bastante-largo", type: "text" });
await call(me, "POST", `/guilds/${guild.id}/channels`, { name: "Sala de voz", type: "voice" });
const invite = await call(me, "POST", `/guilds/${guild.id}/invites`, { channelId: text.id });
const cast = [
  ["ana", "online"], ["beto", "idle"], ["caro", "dnd"], ["dario", "invisible"], ["elena", null],
  ["nombre_de_usuario_largo_x", "online"], ["fede", "live"], ["gabi", "live"], ["hugo", null], ["ines", "online"],
];
const friends = {};
for (const [name, state] of cast) {
  const p = await person(name);
  friends[name] = p.id;
  await call(p, "POST", `/invites/${invite.code}/use`);
  const f = await call(me, "POST", "/relationships", { targetUsername: p.username, type: "pending" });
  await call(p, "PATCH", `/relationships/${f.id}`, { action: "accept" });
  if (state) await call(p, "POST", "/users/@me/heartbeat");
  if (["idle", "dnd", "invisible"].includes(state)) await call(p, "PATCH", "/users/@me/presence", { status: state });
  if (state === "live")
    redis("HSET", `nexe:presence:${p.id}`, "streamingLive", "true", "streamTitle", "Noche de juegos con la comunidad, ¡pasen!", "streamGame", "The Legend of Zelda: Tears of the Kingdom", "streamViewers", "1234", "streamStartedAt", new Date(Date.now() - 5e6).toISOString());
  if (["caro", "fede"].includes(name)) await call(me, "PUT", `/guilds/${guild.id}/members/${p.id}/roles/${role.id}`);
  if (name === "ana") await call(p, "POST", `/channels/${text.id}/messages`, { content: "¡Hola a todos! ¿Listos para el directo de hoy? Este mensaje es largo a propósito, para ver cómo se reparte el texto en varias líneas cuando la ventana es estrecha y si algo se sale de su sitio." });
}

// Un aviso de cada tipo: mención, rol, @everyone y, en un canal con «Todos los mensajes», uno cualquiera.
const talker = await person("karla");
await call(talker, "POST", `/invites/${invite.code}/use`);
await call(me, "PUT", `/guilds/${guild.id}/members/${me.id}/roles/${role.id}`);
const quietChannel = (await call(me, "GET", `/guilds/${guild.id}/channels`)).find((c) => c.name.startsWith("un-canal"));
await call(me, "PUT", `/notifications/preferences/${guild.id}`, { level: "all", channelId: quietChannel.id });
for (const [where, content] of [[text, `<@${me.id}> ¿le avisas a <@${friends.beto}>? 🎉 ${"Un mensaje largo para ver cómo se corta. ".repeat(4)}`], [text, `<@&${role.id}> revisen el chat`], [text, "@everyone empezamos ya"], [quietChannel, "Un mensaje sin mencionar a nadie"]])
  await call(talker, "POST", `/channels/${where.id}/messages`, { content });

const dm = await call(me, "POST", "/dm-channels", { targetId: friends.ana });
await call(me, "POST", `/dm-channels/${dm.id}/messages`, { content: "¿Vienes al directo?" });
const mine = await call(me, "POST", `/channels/${text.id}/messages`, { content: "**Empezamos** a las 20:00 en https://example.com :LUL:" });
await call(me, "PUT", `/messages/${mine.id}/reactions/${encodeURIComponent("🎉")}`).catch(() => {});
await call(me, "PATCH", `/messages/${mine.id}`, { content: "**Empezamos** a las 20:30 en https://example.com :LUL:" });
const asks = await person("julia");
await call(asks, "POST", "/relationships", { targetUsername: me.username, type: "pending" });
const banned = await person("spammer");
await call(banned, "POST", `/invites/${invite.code}/use`);
await call(me, "POST", `/guilds/${guild.id}/bans`, { targetId: banned.id, reason: "Publicidad repetida" });

// --- Capturas ---
const es = JSON.parse(readFileSync(join(root, "apps/desktop/src/i18n/es.json"), "utf8"));
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".wasm": "application/wasm", ".json": "application/json" };
const sizes = { minimo: [940, 560], hd: [1280, 720], fhd: [1920, 1080], "2k": [2560, 1440], "4k": [3840, 2160] };
const pick = (env, all) => (env ? all.filter((x) => env.split(",").includes(x)) : all);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ["--no-sandbox", "--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessRespectPreflightResults,BlockInsecurePrivateNetworkRequests"] });
const problems = new Set();

async function open([width, height], lang, tag, session) {
  const ctx = await browser.newContext({ viewport: { width, height }, permissions: [], locale: lang === "es" ? "es-PE" : "en-US" });
  await ctx.route(`${ORIGIN}/**`, (r) => {
    let file = join(app, new URL(r.request().url()).pathname);
    if (!extname(file) || !existsSync(file)) file = join(app, "index.html");
    return r.fulfill({ body: readFileSync(file), contentType: mime[extname(file)] ?? "application/octet-stream" });
  });
  await ctx.addInitScript(([s, l]) => {
    localStorage.setItem("nexe:lang", l);
    if (!s) return;
    localStorage.setItem("token", s.accessToken);
    localStorage.setItem("refreshToken", s.refreshToken);
    localStorage.setItem("user", JSON.stringify(s.user));
  }, [session, lang]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(6000);
  page.on("pageerror", (e) => problems.add(`${tag}: ${e.message}`));
  page.on("requestfailed", (r) => r.url().startsWith(API) && r.failure()?.errorText !== "net::ERR_ABORTED" && problems.add(`${tag}: falló ${r.method()} ${new URL(r.url()).pathname} ${r.failure()?.errorText}`));
  page.on("response", (r) => r.status() >= 400 && r.url().startsWith(API) && problems.add(`${tag}: ${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`));
  return page;
}

/** Lo que se ve mal sin que nadie lo mire: texto cortado, controles fuera de la ventana, botones partidos. */
const inspect = () => {
  const bad = [];
  const top = [...document.querySelectorAll(".fixed.inset-0, .z-modal")].filter((e) => e.offsetParent !== null || getComputedStyle(e).position === "fixed").pop() ?? document.body;
  if (document.documentElement.scrollWidth > innerWidth + 1) bad.push("desplazamiento horizontal de la página");
  for (const e of top.querySelectorAll("*")) {
    const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    const button = e.tagName === "BUTTON";
    if (!own && !button) continue;
    const st = getComputedStyle(e), r = e.getBoundingClientRect();
    if (!r.width || !r.height || st.visibility === "hidden" || st.opacity === "0") continue;
    const text = e.innerText?.trim().replace(/\s+/g, " ").slice(0, 45);
    if (!text) continue;
    if (e.scrollWidth > e.clientWidth + 1 && st.overflowX !== "visible" && st.textOverflow !== "ellipsis" && st.overflowX !== "auto" && e.clientWidth) bad.push(`texto cortado: «${text}»`);
    const clipped = e.closest(".truncate") ; if (!clipped && (r.right > innerWidth + 1 || r.left < -1)) bad.push(`fuera de la ventana: «${text}»`);
    if (button && r.height > 0) {
      const range = document.createRange(); range.selectNodeContents(e);
      const tall = parseFloat(st.lineHeight) || parseFloat(st.fontSize) * 1.5;
      const solo = e.children.length === 0;
      if (solo && range.getBoundingClientRect().height > tall * 1.6) bad.push(`botón en varias líneas: «${text}»`);
    }
  }
  return [...new Set(bad)];
};

async function scenes(size, lang, tag) {
  const t = (k) => (lang === "es" ? es[k] ?? k : k);
  let page;
  const shot = async (n) => {
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(out, `${tag}-${n}.png`) });
    for (const b of await page.evaluate(inspect)) problems.add(`${tag} ${n}: ${b}`);
  };
  const step = async (n, f) => {
    if (process.env.ONLY && !n.startsWith(process.env.ONLY) && !/^(servidor|inicio)$/.test(n)) return;
    try { await f(); await shot(n); } catch (e) { problems.add(`${tag} ${n}: ${e.message.split("\n")[0]}`); await shot(`${n}-fallo`); }
  };
  const title = (k) => page.getByTitle(t(k), { exact: true }).or(page.getByLabel(t(k), { exact: true })).first();
  const button = (k) => page.getByRole("button", { name: t(k), exact: true });
  const esc = async () => { await page.keyboard.press("Escape"); await page.waitForTimeout(150); };

  // Sin sesión
  page = await open(size, lang, tag, null);
  await step("acceso", () => page.goto(`${ORIGIN}/login`));
  await step("registro", () => page.goto(`${ORIGIN}/register`));
  await step("recuperar", () => page.goto(`${ORIGIN}/forgot-password`));
  await page.context().close();

  // Con sesión
  page = await open(size, lang, tag, me.session);
  await page.goto(ORIGIN);
  await page.waitForTimeout(1300);
  await shot("inicio");
  await step("amigos-todos", () => button("All").first().click());
  await step("amigos-pendientes", () => page.getByRole("button", { name: new RegExp(`^${t("Pending")}`) }).first().click());
  await step("amigos-bloqueados", () => page.getByRole("button", { name: new RegExp(`^${t("Blocked")}`) }).first().click());
  await step("amigos-agregar", () => button("Add Friend").first().click());
  await step("grupo-nuevo", () => title("Create Group DM").click());
  await esc(); await page.mouse.click(size[0] - 5, size[1] - 5);
  await step("directo", async () => { await page.getByText(`ana_${run}`).first().click(); await page.waitForTimeout(500); });
  await step("explorar", async () => { await title("Explore Public Servers").click(); await page.waitForTimeout(600); });
  await step("crear-servidor", () => title("Create a server").click());
  await esc(); await button("Cancel").click({ timeout: 500 }).catch(() => {});
  await step("entrar-servidor", () => title("Join a server").click());
  await esc(); await button("Cancel").click({ timeout: 500 }).catch(() => {});
  await step("servidor", async () => { await page.getByLabel("Comunidad de prueba").first().click(); await page.waitForTimeout(900); });
  await step("mensaje-menu", () => page.getByText("¡Hola a todos!").first().click({ button: "right" }));
  await esc(); await page.mouse.click(size[0] / 2, 5);
  await step("hilo", async () => {
    await page.getByText("¡Hola a todos!").first().click({ button: "right" });
    await page.getByText(t("Create Thread"), { exact: true }).click();
    await page.getByPlaceholder(t("Reply in thread...")).fill("Respuesta en el hilo");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(500);
  });
  await title("Close").click({ timeout: 500 }).catch(() => {});
  await step("historial", async () => { await page.getByText(t("(edited)")).first().click(); await page.waitForTimeout(400); });
  await esc();
  await step("emojis", () => title("Emoji").click());
  await esc(); await page.mouse.click(size[0] / 2, 5);
  await step("fijados", () => title("Pinned Messages").click());
  await title("Pinned Messages").click({ timeout: 500 }).catch(() => {});
  await step("buscar", async () => { await title("Search").click(); await page.keyboard.type("directo"); await page.keyboard.press("Enter"); await page.waitForTimeout(700); });
  await esc(); await title("Search").click({ timeout: 500 }).catch(() => {});
  await step("notificaciones", async () => {
    await title("Notifications").click();
    await page.waitForTimeout(600);
    const text = await page.locator(".z-modal").last().innerText();
    if (/<@|[0-9a-f]{8}-/.test(text)) problems.add(`${tag}: la campana muestra ids en vez de nombres`);
    if (!text.includes("Un mensaje sin mencionar a nadie")) problems.add(`${tag}: «Todos los mensajes» no avisa`);
  });
  await esc();
  if (/<@&/.test(await page.locator("body").innerText())) problems.add(`${tag}: el chat muestra el id del rol`);
  // El nivel se guarda y se lee por canal.
  await step("canal-avisos", async () => {
    const channel = page.getByText("un-canal-con-un-nombre-bastante-largo").first();
    const menu = async () => { await channel.click({ button: "right" }); await page.waitForTimeout(400); };
    const active = (k) => button(k).locator("svg").count();
    await menu();
    if (!(await active("All Messages"))) problems.add(`${tag}: el menú no muestra el nivel del canal`);
    await page.getByText(t("Mute Channel"), { exact: true }).click(); await page.waitForTimeout(300);
    await menu();
    if (!(await active("Nothing")) || !(await page.getByText(t("Unmute Channel"), { exact: true }).count())) problems.add(`${tag}: silenciar el canal no se guarda`);
    await button("All Messages").click(); await page.waitForTimeout(300);
    await menu();
  });
  await page.mouse.click(size[0] / 2, 5);
  await step("invitar", async () => { await title("Invite people").click(); await page.waitForTimeout(300); });
  await esc(); await button("Close").click({ timeout: 500 }).catch(() => {});
  await step("crear-canal", () => title("Create channel").click());
  await esc(); await button("Cancel").click({ timeout: 500 }).catch(() => {});
  await step("menu-estado", () => title("Change status").click());
  await step("menu-duracion", () => button("Do Not Disturb").click());
  await esc(); await page.mouse.click(size[0] / 2, 5);
  await step("perfil-corto", () => page.getByTitle(`fede_${run}`).click());
  const cut = await page.evaluate(() => { const r = document.querySelector(".shadow-popover")?.getBoundingClientRect(); return r && (r.bottom > innerHeight || r.right > innerWidth); });
  if (cut) problems.add(`${tag}: la tarjeta de perfil se corta`);
  await step("perfil-completo", () => button("View Full Profile").click());
  await esc(); await page.mouse.click(size[0] / 2, 5);
  // Las filas de la lista de miembros no deben encimarse al cambiar de grupo.
  const overlaps = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('div.absolute[style*="translateY"]')].map((e) => ({ top: e.getBoundingClientRect().top, bottom: e.getBoundingClientRect().top + e.firstElementChild.getBoundingClientRect().height, text: e.innerText.split("\n")[0] })).sort((a, b) => a.top - b.top);
    return rows.flatMap((r, i) => (rows[i + 1] && r.bottom > rows[i + 1].top + 1 ? [`${r.text} / ${rows[i + 1].text}`] : []));
  });
  if (overlaps.length) problems.add(`${tag}: filas encimadas: ${overlaps.join(", ")}`);

  await step("ajustes-cuenta", () => title("User Settings").click());
  for (const [n, k] of [["perfil", "Profiles"], ["seguridad", "Security"], ["privacidad", "Privacy"], ["datos", "Data & Privacy"], ["avisos", "Notifications"], ["voz", "Voice & Video"], ["apariencia", "Appearance"]])
    await step(`ajustes-${n}`, async () => {
      await button(k).last().click();
      await page.waitForTimeout(250);
      await shot(`ajustes-${n}-1`);
      await page.evaluate(() => { const box = [...document.querySelectorAll(".fixed .overflow-y-auto, .fixed [class*=overflow-y]")].sort((a, b) => b.clientHeight * b.clientWidth - a.clientHeight * a.clientWidth)[0]; box?.scrollTo(0, 1e6); });
    });
  await step("dos-pasos", async () => { await button("Security").last().click(); await button("Enable 2FA").click(); await page.waitForTimeout(500); });
  await step("recorte", async () => {
    await button("Profiles").last().click();
    const png = Buffer.from(await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 800; c.height = 500; const x = c.getContext("2d"); x.fillStyle = "#6366f1"; x.fillRect(0, 0, 800, 500); x.fillStyle = "#fff"; x.fillRect(300, 150, 200, 200); return c.toDataURL().split(",")[1]; }), "base64");
    await page.locator('input[type="file"]').first().setInputFiles({ name: "foto.png", mimeType: "image/png", buffer: png });
    await page.waitForTimeout(400);
  });
  await button("Cancel").click({ timeout: 500 }).catch(() => {});
  await esc(); await title("Close (Esc)").click({ timeout: 500 }).catch(() => {});
  // Cada ajuste de Apariencia tiene que cambiar el chat de verdad.
  const look = (values) => page.evaluate((v) => {
    for (const [k, x] of Object.entries(v)) localStorage.setItem(`nexe:${k}`, x);
    dispatchEvent(new CustomEvent("nexe:appearance-change"));
    const q = (s) => document.querySelector(s), shown = (s) => !!q(s) && getComputedStyle(q(s)).display !== "none";
    const base = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
    return { letra: Math.round(parseFloat(getComputedStyle(q(".chat-text")).fontSize) / base), avatares: shown(".chat-avatar"), enlaces: shown(".link-preview"), alto: q(".chat-row").getBoundingClientRect().height };
  }, values);
  await step("apariencia-compacta", async () => {
    const before = await look({});
    const after = await look({ chatFontSize: "20", showAvatars: "false", showLinkPreviews: "false" });
    const tight = await look({ chatFontSize: "14", compactMode: "true", showAvatars: "true" });
    if (before.letra !== 14 || after.letra !== 20) problems.add(`${tag}: el tamaño del texto no se aplica (${before.letra} → ${after.letra})`);
    if (!before.avatares || after.avatares) problems.add(`${tag}: «Mostrar avatares» no se aplica`);
    if (!before.enlaces || after.enlaces) problems.add(`${tag}: «Vista previa de enlaces» no se aplica`);
    if (tight.alto >= before.alto) problems.add(`${tag}: el modo compacto no se aplica`);
  });
  // «Animar emotes» apagado pide la versión fija; los avisos apagados no suenan.
  await step("apariencia-emotes", async () => {
    await page.evaluate(() => localStorage.setItem("nexe:animateEmotes", "false"));
    await page.getByLabel(t("Home"), { exact: true }).first().click();
    await page.getByLabel("Comunidad de prueba").first().click();
    await page.waitForTimeout(700);
    const src = await page.evaluate(() => document.querySelector(".chat-row img[title='LUL'], .chat-row img[title=':LUL:']")?.src);
    if (!src?.includes("/static/")) problems.add(`${tag}: el emote sigue animado (${src})`);
    await page.evaluate(() => localStorage.removeItem("nexe:animateEmotes"));
    const sounds = await page.evaluate(() => {
      let played = 0; const real = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = () => (played++, Promise.resolve());
      localStorage.setItem("nexe:notif:sound", "true");
      const ring = (type) => { const n = played; dispatchEvent(new CustomEvent("nexe:notification", { detail: { id: crypto.randomUUID(), type, content: "x", read: false, createdAt: new Date().toISOString() } })); return played - n; };
      const on = [ring("mention"), ring("reply")];
      localStorage.setItem("nexe:notif:mentions", "false"); localStorage.setItem("nexe:notif:replies", "false");
      const off = [ring("mention"), ring("everyone"), ring("reply"), ring("moderation")];
      for (const k of ["sound", "mentions", "replies"]) localStorage.removeItem(`nexe:notif:${k}`);
      HTMLMediaElement.prototype.play = real;
      return [...on, ...off].join();
    });
    if (sounds !== "1,1,0,0,0,1") problems.add(`${tag}: los avisos de menciones o respuestas no respetan sus ajustes (${sounds})`);
  });
  await look({ chatFontSize: "14", compactMode: "false", showAvatars: "true", showLinkPreviews: "true" }).catch(() => {});
  await step("servidor-general", () => title("Server settings").click());
  for (const [n, k] of [["canales", "Channels"], ["roles", "Roles"], ["baneos", "Bans"], ["registro", "Audit Log"], ["automod", "Automod"], ["twitch", "Twitch"], ["peligro", "Danger Zone"]])
    await step(`servidor-${n}`, async () => { await button(k).last().click(); await page.waitForTimeout(350); });
  await step("servidor-confirmar", () => button("Delete Server").last().click());
  await page.context().close();
}

const jobs = pick(process.env.SIZES, Object.keys(sizes)).flatMap((s) => pick(process.env.LANGS, ["es", "en"]).map((l) => [s, l]));
await Promise.all(jobs.map(([s, l]) => scenes(sizes[s], l, `${s}-${l}`)));
await browser.close();
console.log(problems.size ? `avisos:\n${[...problems].join("\n")}` : "sin errores");
