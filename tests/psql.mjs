// Ejecuta SQL en la base de pruebas. La clave va por el entorno y los errores
// se resumen: así nunca aparece en la pantalla ni en un registro.
import { spawnSync } from "node:child_process";

const raw = process.env.NEXE_TEST_DB_URL ?? "";
if (!/\/nexe_test$/.test(raw)) throw new Error("NEXE_TEST_DB_URL debe apuntar a nexe_test");
const url = new URL(raw);

export function sql(query) {
  const r = spawnSync("psql", ["-qAtv", "ON_ERROR_STOP=1"], {
    input: query,
    encoding: "utf8",
    env: {
      ...process.env,
      PGHOST: url.hostname, PGPORT: url.port || "5432", PGDATABASE: url.pathname.slice(1),
      PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password),
    },
  });
  if (r.status !== 0) throw new Error(`psql: ${(r.stderr || r.error?.message || "").split("\n")[0]}`);
  return r.stdout.trim();
}
