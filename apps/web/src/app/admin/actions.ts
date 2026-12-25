"use server";

import { redirect } from "next/navigation";
import { msg } from "@/i18n/core";
import { endAdminSession, startAdminSession } from "@/lib/admin-auth";

const GATEWAY_URL = process.env.NEXE_GATEWAY_URL || "http://localhost:8090";
const ALLOWED_EMAIL = process.env.NEXE_ADMIN_EMAIL;

interface LoginResult {
  error?: string;
}

export async function loginAction(
  _prevState: LoginResult | null,
  formData: FormData
): Promise<LoginResult> {
  const email = formData.get("email") as string;
  const password = formData.get("password") as string;

  if (!email || !password) {
    return { error: msg("Email and password are required.") };
  }

  // Sin NEXE_ADMIN_EMAIL no entra nadie.
  if (!ALLOWED_EMAIL || email !== ALLOWED_EMAIL) {
    return { error: msg("Invalid credentials.") };
  }

  try {
    const res = await fetch(`${GATEWAY_URL}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });

    if (!res.ok) {
      return { error: res.status === 429 ? msg("Too many attempts. Try again later.") : msg("Invalid credentials.") };
    }

    const body = await res.json();
    const accessToken = body?.data?.accessToken;

    if (!accessToken) {
      return { error: msg("Login failed. No token received.") };
    }

    await startAdminSession();
  } catch {
    return { error: msg("Could not connect to the authentication server.") };
  }

  redirect("/admin");
}

export async function logoutAction(): Promise<void> {
  await endAdminSession();
  redirect("/admin/login");
}
