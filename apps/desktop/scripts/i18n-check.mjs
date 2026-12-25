#!/usr/bin/env node
// Comprueba las traducciones de la app: que toda clave usada exista en español,
// que las variables coincidan y que no quede texto escrito a mano en los componentes.
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

const root = new URL("../src/", import.meta.url).pathname;
const es = JSON.parse(readFileSync(join(root, "i18n/es.json"), "utf8"));
const server = JSON.parse(readFileSync(join(root, "i18n/server-es.json"), "utf8"));
const files = readdirSync(root, { recursive: true }).filter((f) => /\.tsx?$/.test(f));
// Nombres propios, unidades y textos que no se traducen.
const visible = /^(title|placeholder|label|description|aria-label|confirmLabel|header)$/;
const plain = /^(Nexe v?|Nexe|Twitch|YouTube|GitHub|GIF|Emoji|Anime|Aurora|Full HD|DeepFilterNet|Español|English|general|TWITCH|PRO|ULTRA|MB|XP|fps|px|kbps|p|[\d.]+ ?(px|kbps|min|FPS)|\d+p \d+fps|nexe\.gg\/|twitch\.tv\/|privacy@nexe\.gg|https:\/\/\.\.\.|you@example\.com|your-server|[^A-Za-z]*)$/;
// Estos llegan del servidor o de atributos y no se ven como llamadas a tr().
const dynamic = new Set(["Website", "joined the server", "pinned a message", "Export failed", "Upload failed", "Request timed out", "Request failed", "Request failed ({n})", "Network error — check your connection", "Session expired — please log in again", "Failed to join voice channel", "Camera is not available in the Linux voice engine yet", "DeepFilterNet worker failed", "Canvas is empty"]);
const used = new Set(dynamic);
const errors = [];

for (const f of files) {
  const src = ts.createSourceFile(f, readFileSync(join(root, f), "utf8"), ts.ScriptTarget.Latest, true);
  const at = (n) => `${relative(".", f)}:${src.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
  const use = (n) => {
    if (!n) return;
    if (ts.isConditionalExpression(n)) return use(n.whenTrue), use(n.whenFalse);
    if (!ts.isStringLiteralLike(n)) return;
    used.add(n.text);
    if (es[n.text] === undefined) errors.push(`${at(n)} sin traducción: ${n.text}`);
  };
  (function visit(n) {
    if (ts.isCallExpression(n)) {
      const name = n.expression.getText();
      if (name === "tr") use(n.arguments[0]);
      if (name === "trn") n.arguments.slice(1).forEach(use);
      if (/^toast\.|^(window\.)?(alert|confirm|prompt)$|^set\w*(Error|Feedback|Success)$/.test(name) && n.arguments[0] && (ts.isStringLiteralLike(n.arguments[0]) || ts.isTemplateExpression(n.arguments[0])) && /[A-Za-z]{2}/.test(n.arguments[0].getText()))
        errors.push(`${at(n)} texto fijo: ${n.arguments[0].getText()}`);
    }
    if (ts.isPropertyAssignment(n) && /^(label|desc|description|title|text|msg|message|header)$/.test(n.name.getText()) && ts.isStringLiteralLike(n.initializer) && /[A-Za-z]{3}/.test(n.initializer.text) && !plain.test(n.initializer.text))
      errors.push(`${at(n)} texto fijo: ${n.initializer.text}`);
    if (ts.isJsxText(n)) {
      const text = n.text.replace(/&\w+;/g, "").replace(/\s+/g, " ").trim();
      if (/[A-Za-z]{2}/.test(text) && !plain.test(text)) errors.push(`${at(n)} texto fijo: ${text}`);
    }
    // {cond ? "texto" : `otro ${x}`} dentro de un elemento o de un atributo visible
    if (ts.isJsxExpression(n) && n.expression && (!ts.isJsxAttribute(n.parent) || visible.test(n.parent.name.getText()))) {
      (function branch(e) {
        if (ts.isParenthesizedExpression(e)) return branch(e.expression);
        if (ts.isConditionalExpression(e)) return branch(e.whenTrue), branch(e.whenFalse);
        if (ts.isBinaryExpression(e)) return branch(e.right);
        const text = ts.isStringLiteralLike(e) ? e.text : ts.isTemplateExpression(e) ? [e.head, ...e.templateSpans.map((s) => s.literal)].map((x) => x.text).join(" ").trim() : "";
        if (/[A-Za-z]{2}/.test(text) && !plain.test(text)) errors.push(`${at(e)} texto fijo: ${text}`);
      })(n.expression);
    }
    if (ts.isJsxAttribute(n) && visible.test(n.name.getText()) && n.initializer && ts.isStringLiteral(n.initializer) && /[A-Za-z]{2}/.test(n.initializer.text) && !plain.test(n.initializer.text))
      errors.push(`${at(n)} texto fijo: ${n.initializer.text}`);
    ts.forEachChild(n, visit);
  })(src);
}
const vars = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
for (const [k, v] of [...Object.entries(es), ...Object.entries(server)]) {
  if (vars(k) !== vars(v)) errors.push(`variables distintas: ${k}`);
  if (!v.trim()) errors.push(`vacía: ${k}`);
}
const unused = Object.keys(es).filter((k) => !used.has(k));
if (unused.length) errors.push(...unused.map((k) => `sin uso: ${k}`));
console.log(errors.length ? errors.join("\n") : `traducciones completas: ${Object.keys(es).length} textos y ${Object.keys(server).length} errores del servidor`);
process.exit(errors.length ? 1 : 0);
