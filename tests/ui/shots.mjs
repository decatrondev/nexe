#!/usr/bin/env node
// Capturas de la app real contra el laboratorio, con datos de todos los casos.
//
//   infra/scripts/lab.sh start
//   (cd apps/desktop && VITE_NEXE_API_URL=http://127.0.0.1:13037 VITE_NEXE_WS_URL=ws://127.0.0.1:18090/ws \
//      npx vite build --outDir ../../target/lab/app --emptyOutDir)
//   node tests/ui/shots.mjs [carpeta]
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
  if (name === "ana") await call(p, "POST", `/channels/${text.id}/messages`, { content: "¡Hola a todos! ¿Listos para el directo de hoy?" });
}

await call(me, "POST", "/dm-channels", { targetId: friends.ana });

// --- Capturas ---
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".wasm": "application/wasm", ".json": "application/json" };
const sizes = { minimo: [940, 560], hd: [1280, 720], fhd: [1920, 1080], "2k": [2560, 1440], "4k": [3840, 2160] };
const only = process.env.SIZES?.split(",");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ["--no-sandbox", "--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessRespectPreflightResults,BlockInsecurePrivateNetworkRequests"] });
const problems = [];
async function open([width, height], tag) {
  const ctx = await browser.newContext({ viewport: { width, height }, permissions: [] });
  await ctx.route(`${ORIGIN}/**`, (r) => {
    let file = join(app, new URL(r.request().url()).pathname);
    if (!extname(file) || !existsSync(file)) file = join(app, "index.html");
    return r.fulfill({ body: readFileSync(file), contentType: mime[extname(file)] ?? "application/octet-stream" });
  });
  await ctx.addInitScript((s) => {
    localStorage.setItem("token", s.accessToken);
    localStorage.setItem("refreshToken", s.refreshToken);
    localStorage.setItem("user", JSON.stringify(s.user));
  }, me.session);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => problems.push(`${tag}: ${e.message}`));
  page.on("requestfailed", (r) => problems.push(`${tag}: falló ${r.method()} ${r.url().split("?")[0]} ${r.failure()?.errorText}`));
  page.on("response", (r) => r.status() >= 400 && r.url().startsWith(API) && problems.push(`${tag}: ${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`));
  await page.goto(ORIGIN);
  return page;
}
for (const [tag, size] of Object.entries(sizes)) {
  if (only && !only.includes(tag)) continue;
  const page = await open(size, tag);
  const shot = async (n) => { await page.waitForTimeout(350); await page.screenshot({ path: join(out, `${tag}-${n}.png`) }); };
  const step = async (n, f) => { try { await f(); await shot(n); } catch (e) { problems.push(`${tag} ${n}: ${e.message.split("\n")[0]}`); await shot(`${n}-fallo`); } };
  page.setDefaultTimeout(4000);
  await page.waitForTimeout(1500);
  await shot("inicio");
  await step("servidor", async () => { await page.getByText("C", { exact: true }).first().click(); await page.waitForTimeout(900); });
  await step("menu-estado", () => page.getByTitle("Change status").click());
  await step("menu-duracion", () => page.getByRole("button", { name: "Do Not Disturb", exact: true }).click());
  await step("invisible", async () => {
    await page.getByRole("button", { name: "Clear after" }).click();
    await page.getByRole("button", { name: "Invisible", exact: true }).click();
    await page.getByRole("button", { name: "1 hour", exact: true }).click();
    await page.waitForTimeout(700);
  });
  await step("perfil-corto", () => page.getByTitle(`fede_${run}`).click());
  await step("perfil-completo", () => page.getByRole("button", { name: "View Full Profile" }).click());
  await step("perfil-desconectado", async () => {
    await page.keyboard.press("Escape");
    await page.mouse.click(size[0] / 2, 5);
    await page.getByTitle(`elena_${run}`).click();
  });
  const cut = await page.evaluate(() => { const r = document.querySelector(".shadow-popover")?.getBoundingClientRect(); return !r || r.bottom > innerHeight || r.right > innerWidth; });
  if (cut) problems.push(`${tag}: la tarjeta de perfil se corta`);
  // Las filas de la lista de miembros no deben encimarse al cambiar de grupo.
  const overlaps = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('div.absolute[style*="translateY"]')].map((e) => ({ top: e.getBoundingClientRect().top, bottom: e.getBoundingClientRect().top + e.firstElementChild.getBoundingClientRect().height, text: e.innerText.split("\n")[0] })).sort((a, b) => a.top - b.top);
    return rows.flatMap((r, i) => (rows[i + 1] && r.bottom > rows[i + 1].top + 1 ? [`${r.text} / ${rows[i + 1].text}`] : []));
  });
  if (overlaps.length) problems.push(`${tag}: filas encimadas: ${overlaps.join(", ")}`);
  await call(me, "PATCH", "/users/@me/presence", { status: "online" });
  await step("directo", async () => {
    await page.keyboard.press("Escape");
    await page.mouse.click(size[0] / 2, 5);
    await page.getByText("Comunidad de prueba").first().waitFor();
    await page.locator("button").first().click();
    await page.getByText(`ana_${run}`).first().click();
    await page.waitForTimeout(500);
    await page.keyboard.type("Hola");
  });
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  if (wide) problems.push(`${tag}: hay desplazamiento horizontal`);
  await page.context().close();
}
await browser.close();
console.log(problems.length ? `avisos:\n${[...new Set(problems)].join("\n")}` : "sin errores");
