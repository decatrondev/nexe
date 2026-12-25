import type { Metadata } from "next";
import { LangProvider } from "@/i18n/client";
import { getT } from "@/i18n/server";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const { tr, lang } = await getT();
  const title = tr("Nexe — Communication for Streamers");
  const description = tr("Real-time chat, voice, Twitch integration, auto-roles — all native. Open source.");
  return {
    title,
    description: tr("The communication platform built for streamers. Everything Discord needs bots for, Nexe does natively."),
    openGraph: { title, description, url: "https://nexe.decatron.net", siteName: "Nexe", type: "website", locale: lang === "es" ? "es_ES" : "en_US" },
    twitter: { card: "summary_large_image", title, description },
    metadataBase: new URL("https://nexe.decatron.net"),
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { lang } = await getT();
  return (
    <html lang={lang} className="dark h-full antialiased">
      <body className="min-h-full flex flex-col"><LangProvider lang={lang}>{children}</LangProvider></body>
    </html>
  );
}
