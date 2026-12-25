import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

const COOKIE_NAME = "nexe_admin_session";
const MAX_AGE = 60 * 60 * 24; // 24 horas

// Sin NEXE_ADMIN_SECRET se usa una clave al azar por proceso: al reiniciar hay que volver a entrar.
const shared = globalThis as typeof globalThis & { nexeAdminSecret?: string };
const secret = () =>
  (shared.nexeAdminSecret ??= process.env.NEXE_ADMIN_SECRET || randomBytes(32).toString("hex"));

const sign = (expires: string) => createHmac("sha256", secret()).update(`admin.${expires}`).digest();

/** Solo se llama después de que el gateway haya aceptado la contraseña. */
export async function startAdminSession(): Promise<void> {
  const expires = String(Date.now() + MAX_AGE * 1000);
  (await cookies()).set(COOKIE_NAME, `${expires}.${sign(expires).toString("hex")}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    sameSite: "lax",
    maxAge: MAX_AGE,
  });
}

export async function endAdminSession(): Promise<void> {
  (await cookies()).delete(COOKIE_NAME);
}

export async function isAdminAuthenticated(): Promise<boolean> {
  const [expires = "", mac = ""] = ((await cookies()).get(COOKIE_NAME)?.value ?? "").split(".");
  if (!/^\d{13}$/.test(expires) || !/^[0-9a-f]{64}$/.test(mac)) return false;
  return timingSafeEqual(Buffer.from(mac, "hex"), sign(expires)) && Number(expires) > Date.now();
}

/** Va al principio de cada página del panel: el layout no basta, se puede pedir la página sin él. */
export async function requireAdminPage(): Promise<void> {
  if (!(await isAdminAuthenticated())) redirect("/admin/login");
}
