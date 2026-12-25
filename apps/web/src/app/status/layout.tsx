import type { Metadata } from "next";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { tr } = await getT();
  return { title: tr("Nexe Status"), description: tr("Real-time status of Nexe platform services") };
}

export const dynamic = "force-dynamic";

export default function StatusLayout({ children }: { children: React.ReactNode }) {
  return children;
}
