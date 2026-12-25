const RELEASES_URL = "https://api.github.com/repos/decatrondev/nexe/releases?per_page=10";
export const FLATPAK_REF = "https://nexe.decatron.net/flatpak/net.decatron.Nexe.flatpakref";

export interface ReleaseAsset {
  name: string;
  browser_download_url: string;
  size: number;
  content_type: string;
}
export interface Release {
  tag_name: string;
  published_at: string;
  draft: boolean;
  prerelease: boolean;
  assets: ReleaseAsset[];
}

export const findAsset = (release: Release, extension: string) =>
  release.assets.find((a) => a.name.toLowerCase().endsWith(extension));

/** La última versión con los instaladores ya subidos: GitHub tarda unos minutos en compilarlos. */
export async function getLatestRelease(): Promise<Release | null> {
  try {
    const res = await fetch(RELEASES_URL, {
      next: { revalidate: 300 },
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!res.ok) return null;
    const releases: Release[] = await res.json();
    return releases.find((r) => !r.draft && !r.prerelease && findAsset(r, ".exe") && findAsset(r, ".dmg")) ?? null;
  } catch {
    return null;
  }
}
