// Capturas de la web en dos idiomas y cinco tamaños, contra una base de pruebas.
// Uso: WEB_DIST=.next-new WEB_DB=<base de pruebas> node tests/ui/web-shots.mjs <carpeta>
//   SIZES=movil,hd,fhd,2k,4k  LANGS=es,en  ONLY=<prefijo>  PORT=13013
import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { chromium } from "playwright";

const web = new URL("../../apps/web/", import.meta.url).pathname;
const pg = createRequire(web)("pg");
const out = process.argv[2];
const db = process.env.WEB_DB ?? "";
if (!/_test(\?|$)/.test(db)) throw new Error("WEB_DB tiene que ser una base de pruebas (*_test)");
const port = process.env.PORT ?? "13013";
const base = `http://127.0.0.1:${port}`;
const ALL = { movil: [390, 844], hd: [1280, 720], fhd: [1920, 1080], "2k": [2560, 1440], "4k": [3840, 2160] };
const sizes = (process.env.SIZES ?? Object.keys(ALL).join()).split(",");
const langs = (process.env.LANGS ?? "es,en").split(",");
const problems = new Set();
const answers = new Map();

const pool = new pg.Pool({ connectionString: db });
const id = randomBytes(3).toString("hex");
const name = `web_${id}`;
const { rows: [user] } = await pool.query("INSERT INTO users (username, email, password_hash, email_verified) VALUES ($1, $2, 'x', true) RETURNING id", [name, `${name}@example.com`]);
await pool.query(
  `INSERT INTO profiles (user_id, display_name, bio, level, total_xp, social_links) VALUES ($1, 'Nombre Bastante Largo', 'Hago directos de aventuras los martes y jueves.', 7, 9000, '[{"platform":"youtube","url":"https://youtube.com","verified":true}]')
   ON CONFLICT (user_id) DO UPDATE SET display_name = EXCLUDED.display_name, bio = EXCLUDED.bio, level = 7, total_xp = 9000, social_links = EXCLUDED.social_links`, [user.id]);
await pool.query("INSERT INTO user_badges (user_id, badge_id, displayed) SELECT $1, id, true FROM badges", [user.id]);
for (const [type, data] of [["level_up", { level: 7 }], ["badge_earned", { name: "Early Adopter" }], ["server_joined", {}], ["message_milestone", { count: 12000 }]])
  await pool.query("INSERT INTO profile_activity (user_id, type, data, public) VALUES ($1, $2, $3, true)", [user.id, type, data]);
const { rows: [guild] } = await pool.query("INSERT INTO guilds (name, owner_id, member_count) VALUES ('Comunidad de prueba con nombre largo', $1, 1) RETURNING id", [user.id]);
await pool.query("INSERT INTO guild_members (guild_id, user_id) VALUES ($1, $2)", [guild.id, user.id]);
const code = `w${id}`;
const { rows: [channel] } = await pool.query("INSERT INTO channels (guild_id, name, type) VALUES ($1, 'general', 'text') RETURNING id", [guild.id]);
await pool.query("INSERT INTO invites (code, guild_id, channel_id, inviter_id) VALUES ($1, $2, $3, $4)", [code, guild.id, channel.id, user.id]);

const secret = randomBytes(16).toString("hex");
const server = spawn("node", ["node_modules/next/dist/bin/next", "start", "-p", port, "-H", "127.0.0.1"], {
  cwd: web, stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, NEXT_DIST_DIR: process.env.WEB_DIST ?? ".next", DATABASE_URL: db, NEXE_ADMIN_SECRET: secret },
});
let log = "";
for (const s of [server.stdout, server.stderr]) s.on("data", (d) => (log += d));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });

try {
  for (let i = 0; i < 60; i++) { try { await fetch(`${base}/embed/clip`); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
  const expires = String(Date.now() + 3600_000);
  const session = `${expires}.${createHmac("sha256", secret).update(`admin.${expires}`).digest("hex")}`;
  const pages = [
    ["portada", "/"], ["descargar", "/download"], ["estado", "/status"], ["invitacion", `/invite/${code}`], ["invitacion-vencida", "/invite/nada"],
    ["perfil", `/u/${name}`], ["perfil-no", "/u/nadie"], ["entrar", "/admin/login"], ["panel", "/admin/dashboard"], ["panel-docs", "/admin"],
    ["panel-usuarios", `/admin/users?q=${name}`], ["panel-usuario", `/admin/users/${user.id}`], ["panel-planes", "/admin/tiers"],
  ].filter(([n]) => n.startsWith(process.env.ONLY ?? ""));

  await Promise.all(sizes.flatMap((size) => langs.map(async (lang) => {
    const [width, height] = ALL[size];
    const context = await browser.newContext({ viewport: { width, height }, locale: lang === "es" ? "es-PE" : "en-US" });
    // El inicio de sesión se mira sin sesión; el idioma sale del navegador, no de la cookie.
    await context.addCookies([{ name: "nexe_admin_session", value: session, url: base }]);
    const page = await context.newPage();
    // La API solo acepta los dominios de Nexe: el estado público se pide desde aquí.
    await page.route("https://nexeapi.decatron.net/status**", async (route) => {
      const url = route.request().url();
      if (!answers.has(url)) answers.set(url, fetch(url).then((r) => r.text()));
      await route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: await answers.get(url) });
    });
    page.on("pageerror", (e) => problems.add(`${size}-${lang}: ${e.message.slice(0, 160)}`));
    for (const [shot, path] of pages) {
      const tag = `${size}-${lang} ${shot}`;
      const res = await page.goto(base + path, { waitUntil: "load" });
      if (res.status() !== 200) problems.add(`${tag}: ${res.status()}`);
      if (shot === "estado") await page.locator("h3").nth(5).waitFor({ timeout: 15000 });
      const found = await page.evaluate((l) => {
        const bad = [];
        if (document.documentElement.lang !== l) bad.push(`idioma ${document.documentElement.lang}`);
        if (document.documentElement.scrollWidth > innerWidth + 1) bad.push(`se desborda: ${document.documentElement.scrollWidth} de ${innerWidth}`);
        for (const el of document.querySelectorAll("a, button, h1, h2, h3, p, span, th, dt, dd, label")) {
          const style = getComputedStyle(el);
          if (el.clientWidth && el.scrollWidth > el.clientWidth + 2 && style.overflow !== "visible" && style.textOverflow !== "ellipsis") bad.push(`cortado: ${el.textContent.slice(0, 40)}`);
          if (el.matches("button, a.inline-flex, a[class*=rounded]") && !el.querySelector("img, p, h2") && el.textContent.trim().length < 40 && el.clientHeight > parseFloat(style.lineHeight) * 1.7 + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) && !/\bh-\d/.test(el.className)) bad.push(`botón en varias líneas: ${el.textContent.trim().slice(0, 40)}`);
        }
        return bad;
      }, lang);
      found.forEach((f) => problems.add(`${tag}: ${f}`));
      await page.screenshot({ path: `${out}/${size}-${lang}-${shot}.png`, fullPage: size === "movil" || shot === "portada" });
    }
    if (size === "hd") {
      const other = lang === "es" ? "en" : "es";
      await page.goto(base);
      await Promise.all([page.waitForEvent("load"), page.getByRole("button", { name: other, exact: true }).click()]);
      if ((await page.evaluate(() => document.documentElement.lang)) !== other) problems.add(`${lang}: el selector no cambia a ${other}`);
    }
    await context.close();
  })));
} finally {
  await browser.close();
  server.kill();
  await pool.query("DELETE FROM guilds WHERE id = $1", [guild.id]);
  await pool.query("DELETE FROM users WHERE id = $1", [user.id]);
  await pool.end();
}
if (/⨯|MISSING/.test(log)) problems.add(log.slice(-600));
console.log(problems.size ? `avisos:\n${[...problems].join("\n")}` : "sin errores");
process.exit(problems.size ? 1 : 0);
