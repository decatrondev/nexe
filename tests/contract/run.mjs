#!/usr/bin/env node
// Contrato del backend: compara lo que responde un servidor con lo grabado del sistema en Go.
//
//   infra/scripts/lab.sh start go && node tests/contract/run.mjs record   graba desde Go (18090)
//   infra/scripts/lab.sh start && node tests/contract/run.mjs check    compara nexe-api (13037)
//
// Solo funciona contra el laboratorio: crea cuentas y borra datos.
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { sql } from "../psql.mjs";
import scenario from "./scenario.mjs";

const mode = process.argv[2];
if (!["record", "check"].includes(mode)) throw new Error("uso: run.mjs record|check");
const base = process.env.NEXE_CONTRACT_URL ?? `http://127.0.0.1:${mode === "record" ? 18090 : 13037}`;
const wsBase = process.env.NEXE_CONTRACT_WS ?? "ws://127.0.0.1:18090";
const golden = new URL("./golden/api.json", import.meta.url);

const run = randomBytes(4).toString("hex");
const ip = `2001:db8::${randomBytes(2).toString("hex")}:${randomBytes(2).toString("hex")}`;
const PASSWORD = "Clave-de-prueba-1";
const steps = [];
const events = {};
const names = new Map(); // id → nombre legible

// Lo que cambia en cada ejecución se reemplaza por una marca.
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const DATE = /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)/g;
const INVITE = /(\/invites\/)[0-9a-f]{8}(\/use)/;
const text = (s) =>
  s
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, "<token>")
    .replace(UUID, (id) => names.get(id.toLowerCase()) ?? "<id>")
    .replace(DATE, "<fecha>")
    .replaceAll(run, "<run>")
    .replace(INVITE, "$1<código>$2");
// Listas que Go devuelve sin orden fijo.
const UNORDERED = [/\/online$/, /\/activity\?/, /\/bulk-presence$/, /\/dm-channels$/];
const sorted = (v) =>
  Array.isArray(v) ? v.map(sorted).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
  : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sorted(x)]))
  : v;
// Diferencias buscadas frente a Go: solo se compara el código de estado. Cada una tiene su prueba en Rust.
const ACCEPTED = {
  "visitante POST /internal/xp": "Rust responde con el formato común de error",
  "beto POST /users/bulk-presence": "de quien nunca se conectó, Go inventa la hora actual como última conexión",
  "beto POST /guilds/live": "sin nadie en directo, Go responde null en vez de una lista vacía",
};
const SECRET_KEYS = new Set(["code", "token", "refreshToken", "accessToken", "ipAddress", "url"]);
function clean(value, key) {
  if (typeof value === "string") return SECRET_KEYS.has(key) && value && !value.startsWith("http://") && !/^[A-Z_a-z]+$/.test(value) ? `<${key}>` : text(value);
  if (Array.isArray(value)) return value.map((x) => clean(x));
  if (value && typeof value === "object")
    return Object.fromEntries(Object.keys(value).sort().map((k) => [text(k), clean(value[k], k)]));
  return value;
}

class Actor {
  constructor(name) {
    this.name = name;
    this.username = `${name}_${run}`;
    this.email = `${name}_${run}@example.com`;
  }
  async call(method, path, body) {
    const headers = { "X-Real-IP": ip };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    const res = await fetch(base + path, { method, headers, body: body && JSON.stringify(body) });
    const raw = await res.text();
    let parsed = raw;
    try { parsed = raw ? JSON.parse(raw) : null; } catch { parsed = raw.trim(); }
    const data = parsed?.data ?? parsed;
    if (typeof data?.id === "string" && !names.has(data.id)) names.set(data.id, `<id ${names.size + 1}>`);
    const cleaned = clean(parsed);
    steps.push({
      step: `${this.name} ${method} ${text(path)}`,
      status: res.status,
      body: UNORDERED.some((r) => r.test(path)) ? sorted(cleaned) : cleaned,
    });
    return data;
  }
  get(p) { return this.call("GET", p); }
  post(p, b) { return this.call("POST", p, b); }
  put(p, b) { return this.call("PUT", p, b); }
  patch(p, b) { return this.call("PATCH", p, b); }
  del(p) { return this.call("DELETE", p); }
}

async function signIn(actor) {
  sql(`INSERT INTO users (username,email,password_hash,email_verified) VALUES ('${actor.username}','${actor.email}',crypt('${PASSWORD}',gen_salt('bf',12)),true);
            INSERT INTO profiles (user_id) SELECT id FROM users WHERE email='${actor.email}' ON CONFLICT DO NOTHING;`);
  const data = await actor.post("/auth/login", { email: actor.email, password: PASSWORD });
  if (!data?.accessToken) throw new Error(`no se pudo iniciar sesión: ${JSON.stringify(data)}`);
  actor.token = data.accessToken;
  actor.id = data.user.id;
  names.set(actor.id, `<${actor.name}>`);
}

const sockets = [];
async function live(...actors) {
  for (const a of actors) {
    const seen = (events[a.name] = []);
    const ws = new WebSocket(`${wsBase}/ws?token=${a.token}`);
    ws.onmessage = (m) => {
      const e = JSON.parse(m.data);
      seen.push(e);
    };
    await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = () => fail(new Error("no conecta el WebSocket")); });
    sockets.push(ws);
    await new Promise((r) => setTimeout(r, 300)); // que el siguiente no vea, según el momento, cómo se conecta este
  }
  await new Promise((r) => setTimeout(r, 700)); // suscripción a los servidores
}

const [ana, beto, caro, visitor] = ["ana", "beto", "caro", "visitante"].map((n) => new Actor(n));
for (const a of [ana, beto, caro]) await signIn(a);
await scenario({ ana, beto, caro, visitor, v: {}, live });
await new Promise((r) => setTimeout(r, 700));
sockets.forEach((s) => s.close());

const result = {
  steps,
  events: Object.fromEntries(
    // Se limpian al final, cuando ya se conocen todos los ids. El orden y las repeticiones no cuentan.
    Object.entries(events).map(([who, list]) => [
      who,
      [...new Set(list.map((e) => JSON.stringify({ t: e.t, d: clean(e.t === "PRESENCE_UPDATE" ? { userId: e.d.userId, status: e.d.status } : e.d) })))].sort().map((x) => JSON.parse(x)),
    ]),
  ),
};

if (mode === "record") {
  writeFileSync(golden, JSON.stringify(result, null, 1) + "\n");
  console.log(`grabado: ${steps.length} pasos, ${Object.values(result.events).flat().length} eventos`);
} else {
  const want = JSON.parse(readFileSync(golden, "utf8"));
  const bad = [];
  const diff = (where, a, b) => {
    if (JSON.stringify(a) !== JSON.stringify(b)) bad.push(`${where}\n  Go:   ${JSON.stringify(a)}\n  aquí: ${JSON.stringify(b)}`);
  };
  for (let i = 0; i < Math.max(want.steps.length, steps.length); i++) {
    const [a, b] = [want.steps[i], steps[i]];
    const name = a?.step ?? b.step;
    if (name in ACCEPTED) diff(name, a?.status, b?.status);
    else diff(name, a, b);
  }
  for (const who of Object.keys(want.events)) {
    const [go, here] = [want.events[who], result.events[who]].map((l) => l.map((e) => JSON.stringify(e)));
    const minus = (a, b) => a.filter((e) => !b.includes(e) || b.splice(b.indexOf(e), 1) === null);
    diff(`eventos de ${who} (solo los que no coinciden)`, minus(go, [...here]), minus(here, [...go]));
  }
  if (bad.length) { console.error(bad.map((b) => b.slice(0, 900)).join("\n")); console.error(`${bad.length} diferencias`); process.exit(1); }
  console.log(`igual que Go: ${steps.length} pasos, ${Object.values(result.events).flat().length} eventos`);
}
