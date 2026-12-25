import { FLATPAK_REF, findAsset, getLatestRelease } from "@/lib/releases";

const EXTENSIONS: Record<string, string> = { windows: ".exe", mac: ".dmg", macos: ".dmg" };

export async function GET(_req: Request, { params }: { params: Promise<{ platform: string }> }) {
  const { platform } = await params;
  if (platform === "linux") return Response.redirect(FLATPAK_REF, 302);

  const extension = EXTENSIONS[platform];
  if (!extension) {
    return new Response(`Unknown platform. Valid: windows, macos, linux`, { status: 404 });
  }

  const release = await getLatestRelease();
  const asset = release && findAsset(release, extension);
  if (!asset) return new Response("No release found", { status: 404 });

  // El archivo pasa directo de GitHub al navegador.
  const fileRes = await fetch(asset.browser_download_url, { cache: "no-store" });
  if (!fileRes.ok || !fileRes.body) return new Response("Failed to fetch file", { status: 502 });

  return new Response(fileRes.body, {
    headers: {
      "Content-Type": asset.content_type || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${asset.name}"`,
      "Content-Length": String(asset.size),
      "Cache-Control": "public, max-age=300",
    },
  });
}
