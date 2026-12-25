"use server";

import { redirect } from "next/navigation";
import { endAdminSession, startAdminSession } from "@/lib/admin-auth";

const GATEWAY_URL = process.env.NEXE_GATEWAY_URL || "http://localhost:8090";
const ALLOWED_EMAIL = process.env.NEXE_ADMIN_EMAIL || "decagraff@gmail.com";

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
    return { error: "Email and password are required." };
  }

  if (email !== ALLOWED_EMAIL) {
    return { error: "Invalid credentials." };
  }

  try {
    const res = await fetch(`${GATEWAY_URL}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });

    if (!res.ok) {
      const body = await res.json().catch(() => null);
      return {
        error: body?.error || body?.message || "Invalid credentials.",
      };
    }

    const body = await res.json();
    const accessToken = body?.data?.accessToken;

    if (!accessToken) {
      return { error: "Login failed. No token received." };
    }

    await startAdminSession();
  } catch {
    return { error: "Could not connect to the authentication server." };
  }

  redirect("/admin");
}

export async function logoutAction(): Promise<void> {
  await endAdminSession();
  redirect("/admin/login");
}
