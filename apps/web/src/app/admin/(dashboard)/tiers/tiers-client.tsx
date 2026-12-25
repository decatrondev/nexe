"use client";

import { useState } from "react";
import { updateTierLimits } from "./actions";
import { useT } from "@/i18n/client";
import { msg } from "@/i18n/core";

interface TierData {
  tier: string;
  [key: string]: unknown;
}

const TIER_COLORS: Record<string, { label: string; text: string; bg: string; border: string }> = {
  free: { label: msg("Free"), text: "text-slate-300", bg: "bg-slate-500/10", border: "border-slate-700" },
  pro: { label: msg("Pro — $5/mo"), text: "text-blue-400", bg: "bg-blue-500/8", border: "border-blue-500/20" },
  ultra: { label: msg("Ultra — $10/mo"), text: "text-amber-400", bg: "bg-amber-500/8", border: "border-amber-500/20" },
};

interface Field {
  key: string;
  label: string;
  type: "number" | "boolean" | "string" | "bytes";
  category: string;
  hint?: string;
}

const FIELDS: Field[] = [
  // Servers
  { key: "maxOwnedGuilds", label: msg("Max owned servers"), type: "number", category: msg("Servers"), hint: msg("-1 = unlimited") },
  { key: "maxEmojisPerGuild", label: msg("Emojis per server"), type: "number", category: msg("Servers") },
  { key: "maxStickersPerGuild", label: msg("Stickers per server"), type: "number", category: msg("Servers") },
  { key: "chatBridgeChannels", label: msg("Twitch bridge channels"), type: "number", category: msg("Servers"), hint: msg("-1 = unlimited") },
  { key: "serverBoosts", label: msg("Server boosts included"), type: "number", category: msg("Servers") },
  { key: "analyticsDays", label: msg("Analytics history (days)"), type: "number", category: msg("Servers"), hint: msg("-1 = unlimited") },
  // Chat
  { key: "maxMessageLength", label: msg("Max message length"), type: "number", category: msg("Chat") },
  { key: "maxUploadBytes", label: msg("Max upload size (bytes)"), type: "bytes", category: msg("Chat") },
  { key: "uploadStorageBytes", label: msg("Total storage (bytes)"), type: "bytes", category: msg("Chat") },
  // Voice
  { key: "voiceBitrate", label: msg("Voice bitrate (bps)"), type: "number", category: msg("Voice") },
  { key: "screenShareQuality", label: msg("Screen share quality"), type: "string", category: msg("Voice") },
  // Profile
  { key: "maxBioLength", label: msg("Max bio length"), type: "number", category: msg("Profile") },
  { key: "maxSocialLinks", label: msg("Max social links"), type: "number", category: msg("Profile"), hint: msg("-1 = unlimited") },
  { key: "maxBadgesVisible", label: msg("Max badges visible"), type: "number", category: msg("Profile"), hint: msg("-1 = all") },
  { key: "maxClipsShowcase", label: msg("Max featured clips"), type: "number", category: msg("Profile") },
  { key: "featuredServers", label: msg("Featured servers"), type: "number", category: msg("Profile") },
  { key: "animatedAvatar", label: msg("Animated avatar"), type: "boolean", category: msg("Profile") },
  { key: "animatedBanner", label: msg("Animated banner (GIF)"), type: "boolean", category: msg("Profile") },
  { key: "videoBanner", label: msg("Video banner (MP4)"), type: "boolean", category: msg("Profile") },
  { key: "customBackground", label: msg("Custom background"), type: "boolean", category: msg("Profile") },
  { key: "profileEffects", label: msg("Profile effects"), type: "boolean", category: msg("Profile") },
  { key: "profileMusic", label: msg("Profile music"), type: "boolean", category: msg("Profile") },
  { key: "customCss", label: msg("Custom CSS"), type: "boolean", category: msg("Profile") },
  { key: "dragDropLayout", label: msg("Drag & drop layout"), type: "boolean", category: msg("Profile") },
  { key: "vanitySlug", label: msg("Vanity URL slug"), type: "boolean", category: msg("Profile") },
  { key: "visitorCounter", label: msg("Visitor counter"), type: "boolean", category: msg("Profile") },
  // Other
  { key: "prioritySupport", label: msg("Priority support"), type: "boolean", category: msg("Other") },
];

function formatBytes(b: number): string {
  if (b >= 1073741824) return `${(b / 1073741824).toFixed(1)} GB`;
  if (b >= 1048576) return `${(b / 1048576).toFixed(0)} MB`;
  return `${b} B`;
}

export function TiersEditor({ initialTiers }: { initialTiers: TierData[] }) {
  const { tr } = useT();
  const [tiers, setTiers] = useState(initialTiers);
  const [saving, setSaving] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tier: string; ok: boolean; text: string } | null>(null);

  function updateField(tierName: string, key: string, value: unknown) {
    setTiers((prev) =>
      prev.map((t) => (t.tier === tierName ? { ...t, [key]: value } : t))
    );
  }

  async function handleSave(tierName: string) {
    const tierData = tiers.find((t) => t.tier === tierName);
    if (!tierData) return;
    setSaving(tierName);
    setFeedback(null);
    try {
      const { tier, ...data } = tierData;
      await updateTierLimits(tier as string, data);
      setFeedback({ tier: tierName, ok: true, text: tr("Saved!") });
      setTimeout(() => setFeedback(null), 3000);
    } catch {
      setFeedback({ tier: tierName, ok: false, text: tr("Could not save the changes.") });
    } finally {
      setSaving(null);
    }
  }

  const categories = [...new Set(FIELDS.map((f) => f.category))];

  return (
    <div className="space-y-8">
      {/* Tier columns */}
      <div className="grid gap-4 md:grid-cols-3">
        {tiers.map((t) => {
          const tc = TIER_COLORS[t.tier as string] || TIER_COLORS.free;
          return (
            <div key={t.tier as string} className={`rounded-xl border ${tc.border} ${tc.bg} p-0.5`}>
              {/* Header */}
              <div className="rounded-t-[0.625rem] bg-dark-950/80 px-4 py-3">
                <h2 className={`text-lg font-bold ${tc.text}`}>{tr(tc.label)}</h2>
              </div>

              {/* Fields by category */}
              <div className="space-y-0.5 p-0.5">
                {categories.map((cat) => (
                  <div key={cat} className="rounded-lg bg-dark-900/80 px-4 py-3">
                    <h3 className="mb-2.5 text-[0.625rem] font-bold uppercase tracking-widest text-slate-500">{tr(cat)}</h3>
                    <div className="space-y-2.5">
                      {FIELDS.filter((f) => f.category === cat).map((field) => {
                        const val = t[field.key];
                        return (
                          <div key={field.key}>
                            <label className="mb-1 flex items-center gap-1.5 text-[0.6875rem] text-slate-400">
                              {tr(field.label)}
                              {field.hint && <span className="text-[0.5625rem] text-slate-500">({tr(field.hint)})</span>}
                            </label>
                            {field.type === "boolean" ? (
                              <button
                                type="button"
                                onClick={() => updateField(t.tier as string, field.key, !val)}
                                className={`rounded-md px-3 py-1 text-[0.6875rem] font-semibold transition-all ${
                                  val
                                    ? "bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/20"
                                    : "bg-dark-800 text-slate-500 ring-1 ring-white/[0.04]"
                                }`}
                              >
                                {val ? tr("Enabled") : tr("Disabled")}
                              </button>
                            ) : field.type === "bytes" ? (
                              <div>
                                <input
                                  type="number"
                                  value={val as number}
                                  onChange={(e) => updateField(t.tier as string, field.key, Number(e.target.value))}
                                  className="w-full rounded-md border border-white/[0.06] bg-dark-800 px-2.5 py-1.5 text-xs tabular-nums text-white outline-none focus:border-nexe-500"
                                />
                                <p className="mt-0.5 text-[0.5625rem] text-slate-500">{formatBytes(val as number)}</p>
                              </div>
                            ) : field.type === "string" ? (
                              <input
                                type="text"
                                value={(val as string) || ""}
                                onChange={(e) => updateField(t.tier as string, field.key, e.target.value)}
                                className="w-full rounded-md border border-white/[0.06] bg-dark-800 px-2.5 py-1.5 text-xs text-white outline-none focus:border-nexe-500"
                              />
                            ) : (
                              <input
                                type="number"
                                value={val as number}
                                onChange={(e) => updateField(t.tier as string, field.key, Number(e.target.value))}
                                className="w-full rounded-md border border-white/[0.06] bg-dark-800 px-2.5 py-1.5 text-xs tabular-nums text-white outline-none focus:border-nexe-500"
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              {/* Save */}
              <div className="px-4 py-3">
                {feedback?.tier === t.tier && (
                  <p className={`mb-2 text-xs ${feedback.ok ? "text-emerald-400" : "text-red-400"}`}>{feedback.text}</p>
                )}
                <button
                  onClick={() => handleSave(t.tier as string)}
                  disabled={saving === t.tier}
                  className={`w-full rounded-lg px-4 py-2.5 text-xs font-bold transition-all disabled:opacity-50 ${
                    t.tier === "ultra"
                      ? "bg-amber-500/20 text-amber-400 hover:bg-amber-500/30"
                      : t.tier === "pro"
                      ? "bg-blue-500/20 text-blue-400 hover:bg-blue-500/30"
                      : "bg-white/[0.06] text-slate-300 hover:bg-white/[0.1]"
                  }`}
                >
                  {saving === t.tier ? tr("Saving...") : tr("Save {tier}", { tier: tc.label.split(" —")[0] })}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Info */}
      <div className="rounded-xl border border-white/[0.04] bg-white/[0.01] p-4">
        <p className="text-[0.6875rem] text-slate-500">
          {tr("Changes are cached in Redis for 5 minutes. Restart the gateway service to apply immediately. A value of -1 means unlimited. Upload sizes are in bytes (25 MB = 26214400, 100 MB = 104857600, 500 MB = 524288000).")}
        </p>
      </div>
    </div>
  );
}
