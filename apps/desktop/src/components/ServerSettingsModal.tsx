import { useEffect, useMemo, useState, type FormEvent } from "react";
import { loadUsernames, useGuildStore } from "../stores/guild";
import { useAuthStore } from "../stores/auth";
import { api, type Channel, type Role, type Ban, type AuditLogEntry } from "../lib/api";
import { hasPermission, computePermissions, Permissions } from "../lib/permissions";
import { FREE_TIER_LIMITS } from "../lib/limits";
import { Tabs, TabList, TabPanel, Select, Button, ConfirmDialog, ColorPicker, DEFAULT_PRESETS, type TabItem } from "@nexe/ui";
import { errorText, locale, tr } from "../i18n";

interface ServerSettingsModalProps {
  guildId: string;
  onClose: () => void;
}

const EMPTY_CHANNELS: Channel[] = [];

export default function ServerSettingsModal({ guildId, onClose }: ServerSettingsModalProps) {
  // Permission computation
  const user = useAuthStore((s) => s.user);
  const allRoles = useGuildStore((s) => s.roles);
  const memberRolesMap = useGuildStore((s) => s.memberRoles);
  const guilds = useGuildStore((s) => s.guilds);
  const guild = guilds.find((g) => g.id === guildId);
  const isOwner = guild?.ownerId === user?.id;
  const guildRoles = allRoles[guildId] ?? [];
  const myRoleIds = memberRolesMap[user?.id ?? ""] || [];
  const myPerms = computePermissions(myRoleIds, guildRoles);

  // Build tabs based on permissions
  const availableTabs = useMemo(() => {
    const tabs: TabItem[] = [];
    if (isOwner || hasPermission(myPerms, Permissions.MANAGE_GUILD))
      tabs.push({ id: "overview", label: tr("Overview") });
    if (isOwner || hasPermission(myPerms, Permissions.MANAGE_CHANNELS))
      tabs.push({ id: "channels", label: tr("Channels") });
    if (isOwner || hasPermission(myPerms, Permissions.MANAGE_ROLES))
      tabs.push({ id: "roles", label: tr("Roles") });
    if (isOwner || hasPermission(myPerms, Permissions.BAN_MEMBERS))
      tabs.push({ id: "bans", label: tr("Bans") });
    if (isOwner || hasPermission(myPerms, Permissions.MANAGE_GUILD))
      tabs.push({ id: "audit", label: tr("Audit Log") });
    if (isOwner || hasPermission(myPerms, Permissions.MANAGE_GUILD))
      tabs.push({ id: "automod", label: tr("Automod") });
    if (isOwner)
      tabs.push({ id: "twitch", label: "Twitch", color: "text-[#9146FF] hover:text-[#a970ff]" });
    tabs.push({ id: "danger", label: tr("Danger Zone"), color: "text-red-400 hover:text-red-300" });
    return tabs;
  }, [isOwner, myPerms]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-modal flex animate-fade-in" style={{ backgroundColor: "rgb(15, 23, 42)" }}>
      <Tabs defaultTab={availableTabs[0]?.id ?? "danger"} className="flex w-full">
        {/* Sidebar */}
        <div className="flex w-56 shrink-0 flex-col border-r border-dark-800 bg-dark-900 pt-14">
          <div className="flex-1 px-3">
            <TabList tabs={availableTabs} label={tr("Server Settings")} />
          </div>
        </div>

        {/* Content */}
        <div className="flex flex-1 flex-col overflow-hidden">
          {/* Close button */}
          <div className="flex shrink-0 justify-end p-4">
            <button
              onClick={onClose}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-dark-700 text-slate-400 transition-colors hover:border-slate-500 hover:text-slate-200"
              title={tr("Close (Esc)")}
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5 fill-current">
                <path d="M18.3 5.71a1 1 0 0 0-1.42 0L12 10.59 7.12 5.71A1 1 0 0 0 5.7 7.12L10.59 12l-4.88 4.88a1 1 0 1 0 1.42 1.42L12 13.41l4.88 4.88a1 1 0 0 0 1.42-1.42L13.41 12l4.88-4.88a1 1 0 0 0 0-1.41z" />
              </svg>
            </button>
          </div>

          {/* Tab content */}
          <div className="flex-1 overflow-y-auto px-10 pb-10">
            <div className="mx-auto max-w-xl">
              <TabPanel id="overview"><OverviewTab guildId={guildId} /></TabPanel>
              <TabPanel id="channels"><ChannelsTab guildId={guildId} /></TabPanel>
              <TabPanel id="roles"><RolesTab guildId={guildId} /></TabPanel>
              <TabPanel id="bans"><BansTab guildId={guildId} /></TabPanel>
              <TabPanel id="audit"><AuditLogTab guildId={guildId} /></TabPanel>
              <TabPanel id="automod"><AutomodTab guildId={guildId} /></TabPanel>
              <TabPanel id="twitch"><TwitchTab guildId={guildId} /></TabPanel>
              <TabPanel id="danger"><DangerZoneTab guildId={guildId} onClose={onClose} /></TabPanel>
            </div>
          </div>
        </div>
      </Tabs>
    </div>
  );
}

// ---- Overview Tab ----

function OverviewTab({ guildId }: { guildId: string }) {
  const guild = useGuildStore((s) => s.guilds.find((g) => g.id === guildId));
  const updateGuild = useGuildStore((s) => s.updateGuild);
  const allChannels = useGuildStore((s) => s.channels);
  const channels = allChannels[guildId] || [];
  const textChannels = channels.filter((c) => c.type === "text" || c.type === "announcements");

  const [name, setName] = useState(guild?.name ?? "");
  const [description, setDescription] = useState(guild?.description ?? "");
  const [systemChannelId, setSystemChannelId] = useState(guild?.systemChannelId ?? "");
  const [accentColor, setAccentColor] = useState(guild?.accentColor ?? "");
  const [discoverable, setDiscoverable] = useState(guild?.discoverable ?? false);
  const [discoverCategory, setDiscoverCategory] = useState(guild?.category ?? "");
  const [discoverTags, setDiscoverTags] = useState(guild?.tags?.join(", ") ?? "");
  const [vanityUrl, setVanityUrl] = useState(guild?.vanityUrl ?? "");
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [allowDms, setAllowDms] = useState(true);
  const [dmToggleLoaded, setDmToggleLoaded] = useState(false);

  useEffect(() => {
    api.getServerDMToggle(guildId).then((r) => { setAllowDms(r.allowDms); setDmToggleLoaded(true); }).catch(() => setDmToggleLoaded(true));
  }, [guildId]);

  async function handleDmToggle(v: boolean) {
    setAllowDms(v);
    try {
      await api.setServerDMToggle(guildId, v);
    } catch {
      setAllowDms(!v);
    }
  }

  const hasChanges = name !== (guild?.name ?? "") || description !== (guild?.description ?? "") || systemChannelId !== (guild?.systemChannelId ?? "") || accentColor !== (guild?.accentColor ?? "") || discoverable !== (guild?.discoverable ?? false) || discoverCategory !== (guild?.category ?? "") || discoverTags !== (guild?.tags?.join(", ") ?? "") || vanityUrl !== (guild?.vanityUrl ?? "");

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!hasChanges || !name.trim()) return;
    setLoading(true);
    setFeedback(null);
    try {
      const tags = discoverTags.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 10);
      await updateGuild(guildId, {
        name: name.trim(),
        description: description.trim(),
        systemChannelId: systemChannelId || null,
        accentColor: accentColor || null,
        discoverable,
        category: discoverCategory || null,
        tags,
        vanityUrl: vanityUrl.trim() || null,
      });
      setFeedback({ type: "success", message: tr("Server settings saved!") });
    } catch (err) {
      setFeedback({ type: "error", message: errorText(err, tr("Failed to save changes")) });
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <h2 className="mb-6 text-xl font-bold text-slate-100">{tr("Overview")}</h2>
      {feedback && (
        <div
          className={`mb-4 rounded-lg px-4 py-3 text-sm border ${
            feedback.type === "success"
              ? "bg-green-500/10 text-green-400 border-green-500/20"
              : "bg-red-500/10 text-red-400 border-red-500/20"
          }`}
        >
          {feedback.message}
        </div>
      )}
      <form onSubmit={handleSave} className="space-y-5">
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-300">
            {tr("Server Name")}
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="w-full rounded-lg border border-dark-700 bg-dark-900 px-4 py-2.5 text-sm text-slate-200 outline-none transition-colors placeholder:text-slate-500 focus:border-nexe-500"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-300">
            {tr("Description")}
          </label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            className="w-full resize-none rounded-lg border border-dark-700 bg-dark-900 px-4 py-2.5 text-sm text-slate-200 outline-none transition-colors placeholder:text-slate-500 focus:border-nexe-500"
            placeholder={tr("What is this server about?")}
          />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-300">
            {tr("System Messages Channel")}
          </label>
          <p className="mb-2 text-xs text-slate-500">
            {tr("Where join notifications and pin messages appear.")}
          </p>
          <select
            value={systemChannelId}
            onChange={(e) => setSystemChannelId(e.target.value)}
            className="w-full rounded-lg border border-dark-700 bg-dark-900 px-4 py-2.5 text-sm text-slate-200 outline-none transition-colors focus:border-nexe-500"
          >
            <option value="">{tr("First text channel (default)")}</option>
            {textChannels.map((ch) => (
              <option key={ch.id} value={ch.id}># {ch.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-300">
            {tr("Server Accent Color")}
          </label>
          <p className="mb-2 text-xs text-slate-500">
            {tr("Choose a color theme for your server. Applied to UI accents when members view this server.")}
          </p>
          <div className="flex items-center gap-3">
            <ColorPicker value={accentColor} onChange={setAccentColor} presets={DEFAULT_PRESETS} />
            {accentColor && (
              <button
                type="button"
                onClick={() => setAccentColor("")}
                className="text-xs text-slate-500 hover:text-slate-300 transition-colors"
              >
                {tr("Reset to default")}
              </button>
            )}
          </div>
        </div>
        <button
          type="submit"
          disabled={loading || !hasChanges || !name.trim()}
          className="rounded-lg bg-nexe-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-nexe-600 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {loading ? tr("Saving...") : tr("Save Changes")}
        </button>
      </form>

      {/* Per-server DM toggle */}
      {dmToggleLoaded && (
        <div className="mt-8 border-t border-dark-700 pt-6">
          <h3 className="mb-1 text-sm font-semibold text-slate-200">{tr("Direct Messages")}</h3>
          <p className="mb-3 text-xs text-slate-500">
            {tr("Allow other members of this server to send you direct messages.")}
          </p>
          <label className="flex items-center gap-3 cursor-pointer">
            <div
              onClick={() => handleDmToggle(!allowDms)}
              className={`relative h-6 w-11 rounded-full transition-colors ${allowDms ? "bg-nexe-500" : "bg-dark-600"}`}
            >
              <div className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${allowDms ? "translate-x-[1.375rem]" : "translate-x-0.5"}`} />
            </div>
            <span className="text-sm text-slate-300">
              {allowDms ? tr("Enabled") : tr("Disabled")}
            </span>
          </label>
        </div>
      )}

      {/* Server Discovery */}
      <div className="mt-8 border-t border-dark-700 pt-6">
        <h3 className="mb-1 text-sm font-semibold text-slate-200">{tr("Server Discovery")}</h3>
        <p className="mb-3 text-xs text-slate-500">
          {tr("Make your server visible in the public server directory so anyone can find and join it.")}
        </p>
        <label className="flex items-center gap-3 cursor-pointer mb-4">
          <div
            onClick={() => setDiscoverable(!discoverable)}
            className={`relative h-6 w-11 rounded-full transition-colors ${discoverable ? "bg-nexe-500" : "bg-dark-600"}`}
          >
            <div className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${discoverable ? "translate-x-[1.375rem]" : "translate-x-0.5"}`} />
          </div>
          <span className="text-sm text-slate-300">
            {discoverable ? tr("Listed in Discovery") : tr("Hidden from Discovery")}
          </span>
        </label>

        {discoverable && (
          <div className="space-y-4 rounded-lg border border-dark-700 bg-dark-900/50 p-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-300">
                {tr("Category")}
              </label>
              <select
                value={discoverCategory}
                onChange={(e) => setDiscoverCategory(e.target.value)}
                className="w-full rounded-lg border border-dark-700 bg-dark-900 px-4 py-2.5 text-sm text-slate-200 outline-none transition-colors focus:border-nexe-500"
              >
                <option value="">{tr("Select a category")}</option>
                <option value="gaming">{tr("Gaming")}</option>
                <option value="streaming">{tr("Streaming")}</option>
                <option value="music">{tr("Music")}</option>
                <option value="art">{tr("Art & Design")}</option>
                <option value="tech">{tr("Technology")}</option>
                <option value="education">{tr("Education")}</option>
                <option value="community">{tr("Community")}</option>
                <option value="anime">{tr("Anime & Manga")}</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-300">
                {tr("Tags")}
              </label>
              <p className="mb-2 text-xs text-slate-500">
                {tr("Comma-separated tags to help people find your server (max 10).")}
              </p>
              <input
                type="text"
                value={discoverTags}
                onChange={(e) => setDiscoverTags(e.target.value)}
                placeholder={tr("e.g. valorant, fps, competitive")}
                className="w-full rounded-lg border border-dark-700 bg-dark-900 px-4 py-2.5 text-sm text-slate-200 outline-none transition-colors placeholder:text-slate-500 focus:border-nexe-500"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-300">
                {tr("Vanity URL")}
              </label>
              <p className="mb-2 text-xs text-slate-500">
                {tr("Custom URL slug for your server (e.g. nexe.gg/yourserver).")}
              </p>
              <div className="flex items-center gap-2">
                <span className="text-sm text-slate-500">nexe.gg/</span>
                <input
                  type="text"
                  value={vanityUrl}
                  onChange={(e) => setVanityUrl(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                  placeholder="your-server"
                  maxLength={32}
                  className="flex-1 rounded-lg border border-dark-700 bg-dark-900 px-4 py-2.5 text-sm text-slate-200 outline-none transition-colors placeholder:text-slate-500 focus:border-nexe-500"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

// ---- Channels Tab ----

function ChannelsTab({ guildId }: { guildId: string }) {
  const allChannels = useGuildStore((s) => s.channels);
  const channels = allChannels[guildId] ?? EMPTY_CHANNELS;
  const allRolesMap = useGuildStore((s) => s.roles);
  const guildRoles = allRolesMap[guildId] ?? [];
  const updateChannelStore = useGuildStore((s) => s.updateChannel);
  const deleteChannelStore = useGuildStore((s) => s.deleteChannel);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editSlowmode, setEditSlowmode] = useState(0);
  const [showPermsForId, setShowPermsForId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Channel overrides state
  const [overrides, setOverrides] = useState<Record<string, { id?: string; channelId: string; targetId: string; targetType: string; allow: number; deny: number }[]>>({});
  const [overrideSaving, setOverrideSaving] = useState(false);

  async function loadOverrides(channelId: string) {
    try {
      const data = await api.getChannelOverrides(channelId);
      setOverrides((prev) => ({ ...prev, [channelId]: data }));
    } catch {
      // ignore
    }
  }

  function getOverrideState(channelId: string, roleId: string, bit: number): "allow" | "deny" | "inherit" {
    const channelOverrides = overrides[channelId] ?? [];
    const ov = channelOverrides.find((o) => o.targetId === roleId && o.targetType === "role");
    if (!ov) return "inherit";
    if (ov.allow & bit) return "allow";
    if (ov.deny & bit) return "deny";
    return "inherit";
  }

  async function cycleOverride(channelId: string, roleId: string, bit: number) {
    const current = getOverrideState(channelId, roleId, bit);
    const channelOverrides = overrides[channelId] ?? [];
    const existing = channelOverrides.find((o) => o.targetId === roleId && o.targetType === "role");

    let allow = existing?.allow ?? 0;
    let deny = existing?.deny ?? 0;

    // Cycle: inherit → allow → deny → inherit
    if (current === "inherit") {
      allow |= bit;
      deny &= ~bit;
    } else if (current === "allow") {
      allow &= ~bit;
      deny |= bit;
    } else {
      allow &= ~bit;
      deny &= ~bit;
    }

    setOverrideSaving(true);
    try {
      // If both allow and deny are 0, delete the override
      if (allow === 0 && deny === 0 && existing?.id) {
        await api.deleteChannelOverride(existing.id);
      } else {
        await api.upsertChannelOverride(channelId, roleId, "role", allow, deny);
      }
      await loadOverrides(channelId);
    } catch {
      // ignore
    } finally {
      setOverrideSaving(false);
    }
  }

  const SLOWMODE_OPTIONS = [
    { label: tr("Off"), value: 0 },
    { label: "5s", value: 5 },
    { label: "10s", value: 10 },
    { label: "15s", value: 15 },
    { label: "30s", value: 30 },
    { label: "1m", value: 60 },
    { label: "2m", value: 120 },
    { label: "5m", value: 300 },
    { label: "10m", value: 600 },
  ];

  function startEdit(ch: Channel) {
    setEditingId(ch.id);
    setEditName(ch.name);
    setEditSlowmode(ch.slowmodeSeconds ?? 0);
    setShowPermsForId(null);
    setError("");
  }

  async function saveEdit(channelId: string) {
    if (!editName.trim()) return;
    setLoading(true);
    setError("");
    try {
      const ch = channels.find((c) => c.id === channelId);
      const data: { name?: string; slowmodeSeconds?: number } = {};
      if (editName.trim() !== ch?.name) data.name = editName.trim();
      if (editSlowmode !== (ch?.slowmodeSeconds ?? 0)) data.slowmodeSeconds = editSlowmode;
      await updateChannelStore(channelId, Object.keys(data).length > 0 ? data : { name: editName.trim() });
      setEditingId(null);
    } catch (err) {
      setError(errorText(err, tr("Failed to update channel")));
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete(channelId: string) {
    setLoading(true);
    setError("");
    try {
      await deleteChannelStore(channelId);
      setConfirmDeleteId(null);
    } catch (err) {
      setError(errorText(err, tr("Failed to delete channel")));
    } finally {
      setLoading(false);
    }
  }

  const OVERRIDE_PERMS = [
    { name: tr("View Channel"), bit: Permissions.VIEW_CHANNEL },
    { name: tr("Send Messages"), bit: Permissions.SEND_MESSAGES },
    { name: tr("Manage Messages"), bit: Permissions.MANAGE_MESSAGES },
    { name: tr("Manage Channels"), bit: Permissions.MANAGE_CHANNELS },
  ] as const;

  return (
    <>
      <h2 className="mb-6 text-xl font-bold text-slate-100">{tr("Channels")}</h2>
      {error && (
        <div className="mb-4 rounded-lg bg-red-500/10 px-4 py-3 text-sm text-red-400 border border-red-500/20">
          {error}
        </div>
      )}
      {channels.length === 0 ? (
        <p className="text-sm text-slate-500">{tr("No channels in this server.")}</p>
      ) : (
        <div className="space-y-1">
          {channels.map((ch) => (
            <div key={ch.id}>
              <div className="flex items-center gap-2 rounded-lg bg-dark-800/50 px-3 py-2">
                <span className="shrink-0 text-sm text-slate-500">
                  {ch.type === "voice" ? (
                    <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current">
                      <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z" />
                    </svg>
                  ) : (
                    "#"
                  )}
                </span>

                {editingId === ch.id ? (
                  <div className="flex flex-1 flex-col gap-2">
                    <div className="flex items-center gap-2">
                      <input
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") saveEdit(ch.id);
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        className="flex-1 rounded border border-dark-600 bg-dark-900 px-2 py-1 text-sm text-slate-200 outline-none focus:border-nexe-500"
                        autoFocus
                        disabled={loading}
                      />
                      <button
                        onClick={() => saveEdit(ch.id)}
                        disabled={loading || !editName.trim()}
                        className="text-xs text-green-400 hover:text-green-300 disabled:opacity-50"
                      >
                        {tr("Save")}
                      </button>
                      <button
                        onClick={() => setEditingId(null)}
                        className="text-xs text-slate-400 hover:text-slate-300"
                      >
                        {tr("Cancel")}
                      </button>
                    </div>
                    {ch.type === "text" && (
                      <div className="flex items-center gap-2">
                        <label className="text-[0.6875rem] font-medium text-slate-400">{tr("Slowmode:")}</label>
                        <Select
                          value={String(editSlowmode)}
                          onChange={(v) => setEditSlowmode(Number(v))}
                          options={SLOWMODE_OPTIONS.map((opt) => ({ value: String(opt.value), label: opt.label }))}
                          disabled={loading}
                          className="w-32"
                        />
                      </div>
                    )}
                  </div>
                ) : confirmDeleteId === ch.id ? (
                  <div className="flex flex-1 items-center gap-2">
                    <span className="flex-1 truncate text-sm text-red-400">
                      {tr("Delete #{name}?", { name: ch.name })}
                    </span>
                    <button
                      onClick={() => handleDelete(ch.id)}
                      disabled={loading}
                      className="text-xs font-semibold text-red-400 hover:text-red-300 disabled:opacity-50"
                    >
                      {tr("Confirm")}
                    </button>
                    <button
                      onClick={() => setConfirmDeleteId(null)}
                      className="text-xs text-slate-400 hover:text-slate-300"
                    >
                      {tr("Cancel")}
                    </button>
                  </div>
                ) : (
                  <>
                    <span className="flex-1 truncate text-sm text-slate-200">
                      {ch.name}
                    </span>
                    <button
                      onClick={() => {
                        const next = showPermsForId === ch.id ? null : ch.id;
                        setShowPermsForId(next);
                        if (next && !overrides[ch.id]) loadOverrides(ch.id);
                      }}
                      className={`flex h-6 w-6 items-center justify-center rounded transition-colors ${
                        showPermsForId === ch.id ? "text-nexe-400" : "text-slate-500 hover:text-slate-300"
                      }`}
                      title={tr("Channel permissions")}
                    >
                      {/* Shield icon */}
                      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current">
                        <path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm0 10.99h7c-.53 4.12-3.28 7.79-7 8.94V12H5V6.3l7-3.11v8.8z" />
                      </svg>
                    </button>
                    <button
                      onClick={() => startEdit(ch)}
                      className="flex h-6 w-6 items-center justify-center rounded text-slate-500 transition-colors hover:text-slate-300"
                      title={tr("Edit channel")}
                    >
                      {/* Pencil icon */}
                      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current">
                        <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z" />
                      </svg>
                    </button>
                    <button
                      onClick={() => setConfirmDeleteId(ch.id)}
                      className="flex h-6 w-6 items-center justify-center rounded text-slate-500 transition-colors hover:text-red-400"
                      title={tr("Delete channel")}
                    >
                      {/* Trash icon */}
                      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current">
                        <path d="M9 3v1H4v2h1v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6h1V4h-5V3H9zm0 5h2v9H9V8zm4 0h2v9h-2V8z" />
                      </svg>
                    </button>
                  </>
                )}
              </div>

              {/* Channel Permission Overrides Panel */}
              {showPermsForId === ch.id && (
                <div className="ml-6 mt-1 mb-2 rounded-lg border border-dark-700 bg-dark-800/70 p-4">
                  <div className="mb-3">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                      {tr("Permission Overrides")}
                    </h4>
                    <p className="mt-1 text-[0.6875rem] text-slate-500">
                      {tr("Override server-wide role permissions for this channel. Click to cycle: Inherit → Allow → Deny.")}
                    </p>
                  </div>
                  <div className="space-y-2">
                    {guildRoles
                      .filter((r) => !r.isDefault)
                      .map((role) => (
                        <div key={role.id} className="rounded-md bg-dark-900/60 px-3 py-2">
                          <div className="mb-2 flex items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 rounded-full"
                              style={{ backgroundColor: role.color || "#99AAB5" }}
                            />
                            <span className="text-xs font-medium text-slate-300">{role.name}</span>
                          </div>
                          <div className="flex flex-wrap gap-x-4 gap-y-1">
                            {OVERRIDE_PERMS.map((perm) => {
                              const state = getOverrideState(ch.id, role.id, perm.bit);
                              return (
                                <div key={perm.bit} className="flex items-center gap-2">
                                  <span className="text-[0.6875rem] text-slate-400 w-32">{perm.name}</span>
                                  <button
                                    onClick={() => cycleOverride(ch.id, role.id, perm.bit)}
                                    disabled={overrideSaving}
                                    className={`rounded px-2 py-0.5 text-[0.625rem] font-semibold transition-colors disabled:opacity-50 ${
                                      state === "allow"
                                        ? "bg-green-500/20 text-green-400 border border-green-500/30"
                                        : state === "deny"
                                          ? "bg-red-500/20 text-red-400 border border-red-500/30"
                                          : "bg-dark-700 text-slate-500 border border-dark-600 hover:border-dark-500"
                                    }`}
                                    title={tr("Click to cycle")}
                                  >
                                    {state === "allow" ? tr("✓ Allow") : state === "deny" ? tr("✕ Deny") : tr("— Inherit")}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                  </div>
                  {guildRoles.filter((r) => !r.isDefault).length === 0 && (
                    <p className="text-[0.6875rem] text-slate-500 italic">{tr("No custom roles to configure. Create roles first.")}</p>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// ---- Roles Tab ----


const PERMISSION_GROUPS = [
  {
    label: tr("General"),
    perms: [
      { name: tr("Administrator"), bit: Permissions.ADMINISTRATOR, desc: tr("Full access to everything") },
      { name: tr("Manage Server"), bit: Permissions.MANAGE_GUILD, desc: tr("Edit server settings") },
      { name: tr("Manage Channels"), bit: Permissions.MANAGE_CHANNELS, desc: tr("Create, edit, delete channels") },
      { name: tr("Manage Roles"), bit: Permissions.MANAGE_ROLES, desc: tr("Create, edit, assign roles") },
    ],
  },
  {
    label: tr("Moderation"),
    perms: [
      { name: tr("Kick Members"), bit: Permissions.KICK_MEMBERS, desc: tr("Remove members from server") },
      { name: tr("Ban Members"), bit: Permissions.BAN_MEMBERS, desc: tr("Permanently ban members") },
      { name: tr("Timeout Members"), bit: Permissions.TIMEOUT_MEMBERS, desc: tr("Temporarily mute members") },
      { name: tr("Manage Messages"), bit: Permissions.MANAGE_MESSAGES, desc: tr("Delete others' messages") },
    ],
  },
  {
    label: tr("Text"),
    perms: [
      { name: tr("Send Messages"), bit: Permissions.SEND_MESSAGES, desc: tr("Send messages in channels") },
    ],
  },
] as const;

// Reusable permission editor component
function PermissionEditor({ perms, onChange }: { perms: number; onChange: (p: number) => void }) {
  const isAdmin = (perms & Permissions.ADMINISTRATOR) !== 0;

  return (
    <div className="space-y-3">
      {isAdmin && (
        <div className="rounded-md bg-yellow-500/10 border border-yellow-500/20 px-3 py-2 text-[0.75rem] text-yellow-400">
          {tr("Administrator grants all permissions")}
        </div>
      )}
      {PERMISSION_GROUPS.map((group) => (
        <div key={group.label}>
          <p className="mb-1.5 text-[0.6875rem] font-bold uppercase tracking-wide text-slate-500">{group.label}</p>
          <div className="space-y-1">
            {group.perms.map((p) => {
              const isAdminPerm = p.bit === Permissions.ADMINISTRATOR;
              const disabled = !isAdminPerm && isAdmin;
              const checked = (perms & p.bit) === p.bit;
              return (
                <label
                  key={p.bit}
                  className={`flex items-center justify-between rounded-md px-3 py-2 transition-colors ${
                    disabled ? "opacity-50" : "hover:bg-dark-700/50 cursor-pointer"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className={`flex h-5 w-9 items-center rounded-full transition-colors ${
                      (disabled ? true : checked) ? "bg-nexe-600" : "bg-dark-700"
                    }`}>
                      <div className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${
                        (disabled ? true : checked) ? "translate-x-[1.125rem]" : "translate-x-0.5"
                      }`} />
                    </div>
                    <div>
                      <p className="text-[0.8125rem] text-slate-200">{p.name}</p>
                      <p className="text-[0.6875rem] text-slate-500">{p.desc}</p>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={disabled ? true : checked}
                    disabled={disabled}
                    onChange={() => onChange(perms ^ p.bit)}
                    className="sr-only"
                  />
                </label>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function RolesTab({ guildId }: { guildId: string }) {
  const [roles, setRoles] = useState<Role[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Create form
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState(DEFAULT_PRESETS[0]);
  const [newPerms, setNewPerms] = useState(0);

  // Edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editColor, setEditColor] = useState("");
  const [editPerms, setEditPerms] = useState(0);

  // Delete confirmation
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  async function fetchRoles() {
    try {
      const data = await api.getRoles(guildId);
      setRoles(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(errorText(err, tr("Failed to load roles")));
    }
  }

  useEffect(() => {
    fetchRoles();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setLoading(true);
    setError("");
    try {
      const role = await api.createRole(guildId, { name: newName.trim(), color: newColor, permissions: newPerms });
      setRoles((prev) => [...prev, role]);
      setNewName("");
      setNewColor(DEFAULT_PRESETS[0]);
      setNewPerms(0);
      setShowCreate(false);
    } catch (err) {
      setError(errorText(err, tr("Failed to create role")));
    } finally {
      setLoading(false);
    }
  }

  function startEdit(role: Role) {
    setEditingId(role.id);
    setEditName(role.name);
    setEditColor(role.color ?? DEFAULT_PRESETS[0]);
    setEditPerms(role.permissions ?? 0);
    setError("");
  }

  async function saveEdit(roleId: string) {
    if (!editName.trim()) return;
    setLoading(true);
    setError("");
    try {
      const updated = await api.updateRole(roleId, { guildId, name: editName.trim(), color: editColor, permissions: editPerms });
      setRoles((prev) => prev.map((r) => (r.id === roleId ? { ...r, ...updated } : r)));
      setEditingId(null);
    } catch (err) {
      setError(errorText(err, tr("Failed to update role")));
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete(roleId: string) {
    setLoading(true);
    setError("");
    try {
      await api.deleteRole(roleId);
      setRoles((prev) => prev.filter((r) => r.id !== roleId));
      setConfirmDeleteId(null);
    } catch (err) {
      setError(errorText(err, tr("Failed to delete role")));
    } finally {
      setLoading(false);
    }
  }

  // Reorder: swap positions between two roles
  const [reordering, setReordering] = useState(false);

  async function handleMoveRole(role: Role, direction: "up" | "down") {
    // Non-default, non-auto roles only — sorted by position ascending
    const movable = [...roles]
      .filter((r) => !r.isDefault && !r.isAuto)
      .sort((a, b) => a.position - b.position);

    const idx = movable.findIndex((r) => r.id === role.id);
    if (idx === -1) return;

    const swapIdx = direction === "up" ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= movable.length) return;

    const target = movable[swapIdx];
    setReordering(true);
    setError("");
    try {
      // Swap positions
      const rolePos = role.position;
      const targetPos = target.position;
      await Promise.all([
        api.updateRole(role.id, { guildId, position: targetPos }),
        api.updateRole(target.id, { guildId, position: rolePos }),
      ]);
      await fetchRoles();
    } catch (err) {
      setError(errorText(err, tr("Failed to reorder roles")));
    } finally {
      setReordering(false);
    }
  }

  // Sort: @everyone last, auto roles after custom roles, then by position
  const sorted = [...roles].sort((a, b) => {
    if (a.isDefault) return 1;
    if (b.isDefault) return -1;
    if (a.isAuto && !b.isAuto) return 1;
    if (!a.isAuto && b.isAuto) return -1;
    return a.position - b.position;
  });

  // For computing move-ability: only custom (non-default, non-auto) roles
  const movableRoles = sorted.filter((r) => !r.isDefault && !r.isAuto);

  return (
    <>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-100">{tr("Roles")}</h2>
          <p className="text-xs text-slate-500">
            {tr("{n}/{max} roles", { n: roles.length, max: FREE_TIER_LIMITS.MAX_ROLES_PER_GUILD })}
          </p>
        </div>
        {!showCreate && (
          <button
            onClick={() => setShowCreate(true)}
            disabled={roles.length >= FREE_TIER_LIMITS.MAX_ROLES_PER_GUILD}
            className="rounded-lg bg-nexe-500 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-nexe-600 disabled:opacity-50 disabled:cursor-not-allowed"
            title={roles.length >= FREE_TIER_LIMITS.MAX_ROLES_PER_GUILD ? tr("Role limit reached ({n}/{max})", { n: roles.length, max: FREE_TIER_LIMITS.MAX_ROLES_PER_GUILD }) : undefined}
          >
            {tr("Create Role")}
          </button>
        )}
      </div>

      {error && (
        <div className="mb-4 rounded-lg bg-red-500/10 px-4 py-3 text-sm text-red-400 border border-red-500/20">
          {error}
        </div>
      )}

      {/* Create form */}
      {showCreate && (
        <form onSubmit={handleCreate} className="mb-5 rounded-lg border border-dark-700 bg-dark-800/50 p-4 space-y-3">
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-300">
              {tr("Role Name")}
            </label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={tr("New role")}
              required
              autoFocus
              className="w-full rounded-lg border border-dark-600 bg-dark-900 px-4 py-2 text-sm text-slate-200 outline-none transition-colors placeholder:text-slate-500 focus:border-nexe-500"
            />
          </div>
          <ColorPicker value={newColor} onChange={setNewColor} label={tr("Color")} />
          {/* Permissions */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-300">
              {tr("Permissions")}
            </label>
            <div className="rounded-lg border border-dark-700 bg-dark-900 p-3 max-h-60 overflow-y-auto">
              <PermissionEditor perms={newPerms} onChange={setNewPerms} />
            </div>
          </div>

          <div className="flex gap-3 pt-1">
            <button
              type="submit"
              disabled={loading || !newName.trim()}
              className="rounded-lg bg-nexe-500 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-nexe-600 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? tr("Creating...") : tr("Create")}
            </button>
            <button
              type="button"
              onClick={() => { setShowCreate(false); setNewName(""); setNewPerms(0); }}
              className="rounded-lg bg-dark-800 px-4 py-2 text-sm font-medium text-slate-300 transition-colors hover:bg-dark-700"
            >
              {tr("Cancel")}
            </button>
          </div>
        </form>
      )}

      {/* Role list */}
      {sorted.length === 0 ? (
        <p className="text-sm text-slate-500">{tr("No roles in this server.")}</p>
      ) : (
        <div className="space-y-1">
          {sorted.map((role) => {
            const isMovable = !role.isDefault && !role.isAuto;
            const movableIdx = movableRoles.findIndex((r) => r.id === role.id);
            const canMoveUp = isMovable && movableIdx > 0;
            const canMoveDown = isMovable && movableIdx < movableRoles.length - 1;

            return (
            <div
              key={role.id}
              className="flex items-center gap-2 rounded-lg bg-dark-800/50 px-3 py-2"
            >
              {/* Color circle */}
              <span
                className="h-3 w-3 shrink-0 rounded-full"
                style={{ backgroundColor: role.color || "#99AAB5" }}
              />

              {editingId === role.id ? (
                <div className="flex flex-1 flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <input
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") saveEdit(role.id);
                        if (e.key === "Escape") setEditingId(null);
                      }}
                      className="flex-1 rounded border border-dark-600 bg-dark-900 px-2 py-1 text-sm text-slate-200 outline-none focus:border-nexe-500"
                      autoFocus
                      disabled={loading}
                    />
                    <button
                      onClick={() => saveEdit(role.id)}
                      disabled={loading || !editName.trim()}
                      className="text-xs text-green-400 hover:text-green-300 disabled:opacity-50"
                    >
                      {tr("Save")}
                    </button>
                    <button
                      onClick={() => setEditingId(null)}
                      className="text-xs text-slate-400 hover:text-slate-300"
                    >
                      {tr("Cancel")}
                    </button>
                  </div>
                  <ColorPicker value={editColor} onChange={setEditColor} />

                  {/* Permissions */}
                  <div className="mt-3 rounded-lg border border-dark-700 bg-dark-900 p-3 max-h-60 overflow-y-auto">
                    <PermissionEditor perms={editPerms} onChange={setEditPerms} />
                  </div>
                </div>
              ) : confirmDeleteId === role.id ? (
                <div className="flex flex-1 items-center gap-2">
                  <span className="flex-1 truncate text-sm text-red-400">
                    {tr("Delete @{name}?", { name: role.name })}
                  </span>
                  <button
                    onClick={() => handleDelete(role.id)}
                    disabled={loading}
                    className="text-xs font-semibold text-red-400 hover:text-red-300 disabled:opacity-50"
                  >
                    {tr("Confirm")}
                  </button>
                  <button
                    onClick={() => setConfirmDeleteId(null)}
                    className="text-xs text-slate-400 hover:text-slate-300"
                  >
                    {tr("Cancel")}
                  </button>
                </div>
              ) : (
                <>
                  <span className="flex-1 truncate text-sm text-slate-200">
                    {role.name}
                    {role.isDefault && (
                      <span className="ml-2 text-xs text-slate-500">{tr("(default)")}</span>
                    )}
                    {role.isAuto && (
                      <span className="ml-2 text-xs text-purple-400">{tr("(auto)")}</span>
                    )}
                  </span>

                  {/* Reorder arrows — only for custom roles (not default, not auto) */}
                  {isMovable && (
                    <div className="flex flex-col gap-0.5">
                      <button
                        onClick={() => handleMoveRole(role, "up")}
                        disabled={!canMoveUp || reordering || loading}
                        className="flex h-4 w-5 items-center justify-center rounded text-slate-500 transition-colors hover:text-slate-300 disabled:opacity-30 disabled:cursor-not-allowed"
                        title={tr("Move up")}
                      >
                        <svg viewBox="0 0 24 24" className="h-3 w-3 fill-current">
                          <path d="M7.41 15.41L12 10.83l4.59 4.58L18 14l-6-6-6 6z" />
                        </svg>
                      </button>
                      <button
                        onClick={() => handleMoveRole(role, "down")}
                        disabled={!canMoveDown || reordering || loading}
                        className="flex h-4 w-5 items-center justify-center rounded text-slate-500 transition-colors hover:text-slate-300 disabled:opacity-30 disabled:cursor-not-allowed"
                        title={tr("Move down")}
                      >
                        <svg viewBox="0 0 24 24" className="h-3 w-3 fill-current">
                          <path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6z" />
                        </svg>
                      </button>
                    </div>
                  )}

                  {!role.isDefault && !role.isAuto && (
                    <>
                      <button
                        onClick={() => startEdit(role)}
                        className="flex h-6 w-6 items-center justify-center rounded text-slate-500 transition-colors hover:text-slate-300"
                        title={tr("Edit role")}
                      >
                        {/* Pencil icon */}
                        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current">
                          <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z" />
                        </svg>
                      </button>
                      <button
                        onClick={() => setConfirmDeleteId(role.id)}
                        className="flex h-6 w-6 items-center justify-center rounded text-slate-500 transition-colors hover:text-red-400"
                        title={tr("Delete role")}
                      >
                        {/* Trash icon */}
                        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current">
                          <path d="M9 3v1H4v2h1v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6h1V4h-5V3H9zm0 5h2v9H9V8zm4 0h2v9h-2V8z" />
                        </svg>
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
            );
          })}
        </div>
      )}
    </>
  );
}

// ---- Bans Tab ----

function BansTab({ guildId }: { guildId: string }) {
  const [bans, setBans] = useState<Ban[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [unbanning, setUnbanning] = useState<string | null>(null);
  const usernames = useGuildStore((s) => s.usernames);

  useEffect(() => {
    api
      .listBans(guildId)
      .then((data) => {
        const list = Array.isArray(data) ? data : [];
        setBans(list);
        loadUsernames(list.map((b) => b.userId));
      })
      .catch((err) =>
        setError(errorText(err, tr("Failed to load bans"))),
      )
      .finally(() => setLoading(false));
  }, [guildId]);

  async function handleUnban(userId: string) {
    setUnbanning(userId);
    setError("");
    try {
      await api.unbanMember(guildId, userId);
      setBans((prev) => prev.filter((b) => b.userId !== userId));
    } catch (err) {
      setError(errorText(err, tr("Failed to unban user")));
    } finally {
      setUnbanning(null);
    }
  }

  return (
    <>
      <h2 className="mb-6 text-xl font-bold text-slate-100">{tr("Bans")}</h2>
      {error && (
        <div className="mb-4 rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-400">
          {error}
        </div>
      )}
      {loading ? (
        <p className="text-sm text-slate-500">{tr("Loading bans...")}</p>
      ) : bans.length === 0 ? (
        <p className="text-sm text-slate-500">{tr("No banned users")}</p>
      ) : (
        <div className="space-y-1">
          {bans.map((ban) => (
            <div
              key={ban.userId}
              className="flex items-center gap-3 rounded-lg border border-dark-700 bg-dark-800 px-4 py-3"
            >
              <div className="flex-1 min-w-0">
                <p className="truncate text-sm font-medium text-slate-200">
                  {usernames[ban.userId] || ban.userId.slice(0, 8)}
                </p>
                {ban.reason && (
                  <p className="mt-0.5 truncate text-xs text-slate-500">
                    {tr("Reason: {reason}", { reason: ban.reason })}
                  </p>
                )}
              </div>
              <button
                onClick={() => handleUnban(ban.userId)}
                disabled={unbanning === ban.userId}
                className="shrink-0 rounded-md bg-dark-700 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-dark-600 hover:text-slate-100 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {unbanning === ban.userId ? tr("Unbanning...") : tr("Unban")}
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// ---- Audit Log Tab ----

const ACTION_COLORS: Record<string, string> = {
  ban: "bg-red-500/20 text-red-400",
  kick: "bg-orange-500/20 text-orange-400",
  timeout: "bg-yellow-500/20 text-yellow-400",
  unban: "bg-green-500/20 text-green-400",
  mute: "bg-purple-500/20 text-purple-400",
  warn: "bg-amber-500/20 text-amber-400",
};

const ACTION_LABELS: Record<string, string> = {
  ban: tr("Ban"),
  kick: tr("Kick"),
  timeout: tr("Timeout"),
  unban: tr("Unban"),
  mute: tr("Mute"),
  warn: tr("Warn"),
};

function AuditLogTab({ guildId }: { guildId: string }) {
  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const usernames = useGuildStore((s) => s.usernames);

  useEffect(() => {
    api
      .getAuditLog(guildId)
      .then((data) => {
        const list = Array.isArray(data) ? data : [];
        setEntries(list);
        loadUsernames(list.flatMap((e) => [e.moderatorId, e.targetId]));
      })
      .catch((err) =>
        setError(
          errorText(err, tr("Failed to load audit log")),
        ),
      )
      .finally(() => setLoading(false));
  }, [guildId]);

  function formatTime(iso: string) {
    const d = new Date(iso);
    return d.toLocaleString(locale);
  }

  return (
    <>
      <h2 className="mb-6 text-xl font-bold text-slate-100">{tr("Audit Log")}</h2>
      {error && (
        <div className="mb-4 rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-400">
          {error}
        </div>
      )}
      {loading ? (
        <p className="text-sm text-slate-500">{tr("Loading audit log...")}</p>
      ) : entries.length === 0 ? (
        <p className="text-sm text-slate-500">{tr("No moderation actions yet")}</p>
      ) : (
        <div className="space-y-1">
          {entries.map((entry) => (
            <div
              key={entry.id}
              className="rounded-lg border border-dark-700 bg-dark-800 px-4 py-3"
            >
              <div className="flex items-center gap-2">
                <span
                  className={`inline-block rounded px-2 py-0.5 text-xs font-semibold uppercase ${
                    ACTION_COLORS[entry.action] ??
                    "bg-slate-500/20 text-slate-400"
                  }`}
                >
                  {ACTION_LABELS[entry.action] ?? entry.action}
                </span>
                <span className="text-sm text-slate-200">
                  {usernames[entry.moderatorId] ||
                    entry.moderatorId.slice(0, 8)}
                </span>
                <span className="text-xs text-slate-500">→</span>
                <span className="text-sm text-slate-300">
                  {usernames[entry.targetId] || entry.targetId.slice(0, 8)}
                </span>
                <span className="ml-auto text-xs text-slate-500">
                  {formatTime(entry.createdAt)}
                </span>
              </div>
              {entry.reason && (
                <p className="mt-1 text-xs text-slate-500">
                  {tr("Reason: {reason}", { reason: entry.reason })}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// ---- Automod Tab ----

function AutomodTab({ guildId }: { guildId: string }) {
  const [rules, setRules] = useState<{ id: string; type: string; enabled: boolean; config: string; action: string }[]>([]);
  const [blockedWords, setBlockedWords] = useState("");
  const [antiLinks, setAntiLinks] = useState(false);
  const [antiCaps, setAntiCaps] = useState(false);
  const [antiSpam, setAntiSpam] = useState(false);
  const [antiRaid, setAntiRaid] = useState(false);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    api.getAutomodRules(guildId).then((r) => {
      if (r) {
        setRules(r as typeof rules);
        const wordRule = r.find((rule) => rule.type === "blocked_words");
        if (wordRule) {
          try {
            const cfg = JSON.parse(wordRule.config as unknown as string);
            setBlockedWords((cfg.words || []).join("\n"));
          } catch { /* ignore */ }
        }
        setAntiLinks(r.some((rule) => rule.type === "anti_links" && rule.enabled));
        setAntiCaps(r.some((rule) => rule.type === "anti_caps" && rule.enabled));
        setAntiSpam(r.some((rule) => rule.type === "anti_spam" && rule.enabled));
        setAntiRaid(r.some((rule) => rule.type === "anti_raid" && rule.enabled));
      }
    }).catch(() => {}).finally(() => setLoading(false));
  }, [guildId]);

  async function saveBlockedWords() {
    const words = blockedWords.split("\n").map((w) => w.trim()).filter(Boolean);
    const existing = rules.find((r) => r.type === "blocked_words");
    try {
      if (existing) {
        await api.updateAutomodRule(existing.id, { config: { words }, enabled: words.length > 0 });
      } else if (words.length > 0) {
        await api.createAutomodRule(guildId, "blocked_words", { words });
      }
      setFeedback(tr("Saved!"));
      setTimeout(() => setFeedback(""), 2000);
    } catch { setFeedback(tr("Failed to save")); }
  }

  async function toggleRule(type: string, enabled: boolean) {
    const existing = rules.find((r) => r.type === type);
    try {
      if (existing) {
        await api.updateAutomodRule(existing.id, { enabled });
        setRules((prev) => prev.map((r) => r.type === type ? { ...r, enabled } : r));
      } else if (enabled) {
        const configs: Record<string, unknown> = {
          anti_links: { allowedDomains: [] },
          anti_caps: { maxPercent: 70, minLength: 10 },
          anti_spam: { maxMessages: 5, windowSeconds: 10, duplicateCheck: true },
          anti_raid: { maxJoinsPerMinute: 10, minAccountAgeDays: 0 },
        };
        const config = configs[type] || {};
        await api.createAutomodRule(guildId, type, config);
        // Reload
        const r = await api.getAutomodRules(guildId);
        if (r) setRules(r as typeof rules);
      }
    } catch { /* ignore */ }
  }

  if (loading) return <div className="flex justify-center py-8"><div className="h-5 w-5 animate-spin rounded-full border-2 border-dark-600 border-t-nexe-400" /></div>;

  return (
    <>
      <div className="mb-6 flex items-center gap-3">
        <svg className="h-6 w-6 text-nexe-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
        </svg>
        <h2 className="text-xl font-bold text-slate-100">{tr("Automod")}</h2>
      </div>

      <div className="space-y-5">
        {/* Word Filter */}
        <div className="rounded-lg border border-dark-700 bg-dark-800/50 p-5">
          <h3 className="text-sm font-semibold text-slate-200 mb-1">{tr("Blocked Words")}</h3>
          <p className="text-xs text-slate-500 mb-3">
            {tr("Messages containing these words will be blocked. One per line.")}
          </p>
          <textarea
            value={blockedWords}
            onChange={(e) => setBlockedWords(e.target.value)}
            rows={6}
            placeholder={tr("bad-word\nanother phrase")}
            className="w-full resize-none rounded-lg border border-dark-700 bg-dark-900 px-4 py-2.5 text-sm text-slate-200 outline-none transition-colors placeholder:text-slate-600 focus:border-nexe-500 font-mono"
          />
          <div className="mt-3 flex items-center gap-3">
            <button
              onClick={saveBlockedWords}
              className="rounded-lg bg-nexe-500 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-nexe-600"
            >
              {tr("Save")}
            </button>
            {feedback && <span className="text-xs text-green-400">{feedback}</span>}
          </div>
        </div>

        {/* Anti-Links */}
        <div className="flex items-center justify-between rounded-lg border border-dark-700 bg-dark-800/50 p-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-200">{tr("Block Links")}</h3>
            <p className="text-xs text-slate-500 mt-0.5">{tr("Block messages containing URLs")}</p>
          </div>
          <button
            onClick={() => { const v = !antiLinks; setAntiLinks(v); toggleRule("anti_links", v); }}
            className={`relative h-6 w-11 rounded-full transition-colors ${antiLinks ? "bg-nexe-500" : "bg-dark-600"}`}
          >
            <div className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${antiLinks ? "translate-x-5.5 left-0.5" : "left-0.5"}`}
              style={{ transform: antiLinks ? "translateX(22px)" : "translateX(2px)" }}
            />
          </button>
        </div>

        {/* Anti-Caps */}
        <div className="flex items-center justify-between rounded-lg border border-dark-700 bg-dark-800/50 p-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-200">{tr("Block Excessive Caps")}</h3>
            <p className="text-xs text-slate-500 mt-0.5">{tr("Block messages with more than 70% capital letters")}</p>
          </div>
          <button
            onClick={() => { const v = !antiCaps; setAntiCaps(v); toggleRule("anti_caps", v); }}
            className={`relative h-6 w-11 rounded-full transition-colors ${antiCaps ? "bg-nexe-500" : "bg-dark-600"}`}
          >
            <div className="absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform"
              style={{ transform: antiCaps ? "translateX(22px)" : "translateX(2px)" }}
            />
          </button>
        </div>

        {/* Anti-Spam */}
        <div className="flex items-center justify-between rounded-lg border border-dark-700 bg-dark-800/50 p-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-200">{tr("Anti-Spam")}</h3>
            <p className="text-xs text-slate-500 mt-0.5">{tr("Block rapid message sending (5 messages / 10 seconds) and duplicate messages")}</p>
          </div>
          <button
            onClick={() => { const v = !antiSpam; setAntiSpam(v); toggleRule("anti_spam", v); }}
            className={`relative h-6 w-11 rounded-full transition-colors ${antiSpam ? "bg-nexe-500" : "bg-dark-600"}`}
          >
            <div className="absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform"
              style={{ transform: antiSpam ? "translateX(22px)" : "translateX(2px)" }}
            />
          </button>
        </div>

        {/* Anti-Raid */}
        <div className="flex items-center justify-between rounded-lg border border-dark-700 bg-dark-800/50 p-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-200">{tr("Anti-Raid")}</h3>
            <p className="text-xs text-slate-500 mt-0.5">{tr("Block mass joins — max 10 joins per minute triggers protection")}</p>
          </div>
          <button
            onClick={() => { const v = !antiRaid; setAntiRaid(v); toggleRule("anti_raid", v); }}
            className={`relative h-6 w-11 rounded-full transition-colors ${antiRaid ? "bg-nexe-500" : "bg-dark-600"}`}
          >
            <div className="absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform"
              style={{ transform: antiRaid ? "translateX(22px)" : "translateX(2px)" }}
            />
          </button>
        </div>
      </div>
    </>
  );
}

// ---- Twitch Tab ----

const TWITCH_AUTO_ROLES = [
  { name: tr("Lead Moderator"), color: "#00AD03", description: tr("Lead moderator on your Twitch channel") },
  { name: tr("Twitch Mod"), color: "#2ECC71", description: tr("Moderator on your Twitch channel") },
  { name: tr("Twitch VIP"), color: "#E91E63", description: tr("VIP on your Twitch channel") },
  { name: tr("Twitch Sub T3"), color: "#9B59B6", description: tr("Tier 3 subscriber") },
  { name: tr("Twitch Sub T2"), color: "#3498DB", description: tr("Tier 2 subscriber") },
  { name: tr("Twitch Sub T1"), color: "#1ABC9C", description: tr("Tier 1 subscriber") },
  { name: tr("Twitch Follower"), color: "#99AAB5", description: tr("Follows your Twitch channel") },
];

function TwitchIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor">
      <path d="M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0L1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143l-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714z" />
    </svg>
  );
}

function TwitchTab({ guildId }: { guildId: string }) {
  const guild = useGuildStore((s) => s.guilds.find((g) => g.id === guildId));
  const user = useAuthStore((s) => s.user);
  const isEnabled = !!guild?.streamerTwitchId;

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [showDisableConfirm, setShowDisableConfirm] = useState(false);

  async function handleEnable() {
    if (!user?.twitchId) {
      setFeedback({ type: "error", message: tr("Connect your Twitch account first in your User Settings") });
      return;
    }
    setLoading(true);
    setError("");
    setFeedback(null);
    try {
      await api.enableTwitchIntegration(guildId, user.twitchId);

      // Auto-sync ALL members' roles (runs in background on the server)
      try { await api.syncAllTwitchRoles(guildId); } catch { /* non-critical */ }

      // Reload guild data to reflect changes
      await useGuildStore.getState().loadGuilds();
      if (useGuildStore.getState().activeGuildId === guildId) {
        await useGuildStore.getState().setActiveGuild(guildId);
      }

      setFeedback({ type: "success", message: tr("Twitch integration enabled! Auto-roles created and your roles synced.") });
    } catch (err) {
      setError(errorText(err, tr("Failed to enable Twitch integration")));
    } finally {
      setLoading(false);
    }
  }

  async function handleDisable() {
    setLoading(true);
    setError("");
    setFeedback(null);
    try {
      await api.disableTwitchIntegration(guildId);

      await useGuildStore.getState().loadGuilds();
      if (useGuildStore.getState().activeGuildId === guildId) {
        await useGuildStore.getState().setActiveGuild(guildId);
      }

      setFeedback({ type: "success", message: tr("Twitch integration disabled.") });
      setShowDisableConfirm(false);
    } catch (err) {
      setError(errorText(err, tr("Failed to disable Twitch integration")));
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <div className="mb-6 flex items-center gap-3">
        <TwitchIcon className="h-6 w-6 text-[#9146FF]" />
        <h2 className="text-xl font-bold text-slate-100">{tr("Twitch Integration")}</h2>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-400">
          {error}
        </div>
      )}
      {feedback && (
        <div
          className={`mb-4 rounded-lg px-4 py-3 text-sm border ${
            feedback.type === "success"
              ? "bg-green-500/10 text-green-400 border-green-500/20"
              : "bg-red-500/10 text-red-400 border-red-500/20"
          }`}
        >
          {feedback.message}
        </div>
      )}

      {!isEnabled ? (
        /* State A: Not enabled */
        <div className="space-y-5">
          <div className="rounded-lg border border-dark-700 bg-dark-800/50 p-6 text-center">
            <TwitchIcon className="mx-auto mb-4 h-12 w-12 text-[#9146FF]/60" />
            <h3 className="text-lg font-semibold text-slate-200">
              {tr("Connect your Twitch channel")}
            </h3>
            <p className="mt-2 text-sm text-slate-400 max-w-md mx-auto">
              {tr("Enable auto-roles for your community. Subscribers, VIPs, moderators, and followers will automatically receive matching roles in your server.")}
            </p>
            <button
              onClick={handleEnable}
              disabled={loading}
              className="mt-5 inline-flex items-center gap-2 rounded-lg px-6 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ backgroundColor: "#9146FF" }}
              onMouseEnter={(e) => { if (!loading) (e.currentTarget.style.backgroundColor = "#7c3aed"); }}
              onMouseLeave={(e) => { (e.currentTarget.style.backgroundColor = "#9146FF"); }}
            >
              <TwitchIcon className="h-4 w-4" />
              {loading ? tr("Enabling...") : tr("Enable Twitch Integration")}
            </button>
            {!user?.twitchId && (
              <p className="mt-3 text-xs text-yellow-400/80">
                {tr("You need to connect your Twitch account in User Settings first.")}
              </p>
            )}
          </div>
        </div>
      ) : (
        /* State B: Enabled */
        <div className="space-y-5">
          {/* Status header */}
          <div className="flex items-center gap-3 rounded-lg border border-green-500/20 bg-green-500/5 px-4 py-3">
            <div className="flex h-6 w-6 items-center justify-center rounded-full bg-green-500/20">
              <svg viewBox="0 0 24 24" className="h-4 w-4 text-green-400 fill-current">
                <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
              </svg>
            </div>
            <div>
              <p className="text-sm font-semibold text-green-400">{tr("Twitch Integration Active")}</p>
              <p className="text-xs text-slate-500">
                {tr("Connected to channel ID: {id}", { id: guild?.streamerTwitchId ?? "" })}
              </p>
            </div>
          </div>

          {/* Auto-roles list */}
          <div>
            <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-300">
              {tr("Auto-Roles")}
            </h3>
            <div className="space-y-1.5">
              {TWITCH_AUTO_ROLES.map((role) => (
                <div
                  key={role.name}
                  className="flex items-center gap-3 rounded-lg bg-dark-800/50 px-4 py-2.5"
                >
                  <span
                    className="h-3 w-3 shrink-0 rounded-full"
                    style={{ backgroundColor: role.color }}
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-slate-200">{role.name}</p>
                    <p className="text-xs text-slate-500">{role.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Chat Bridge */}
          <BridgeSection guildId={guildId} />

          {/* Info note */}
          <div className="rounded-lg border border-dark-700 bg-dark-800/50 px-4 py-3">
            <p className="text-xs text-slate-400">
              {tr("Roles are assigned automatically when members connect their Twitch account. Members must have their Twitch linked in their User Settings to receive auto-roles.")}
            </p>
          </div>

          {/* Disable integration */}
          <div className="mt-6 rounded-lg border border-red-500/20 bg-red-500/5 p-4">
            <h3 className="text-sm font-semibold text-slate-200">{tr("Disable Integration")}</h3>
            <p className="mt-1 text-xs text-slate-500">
              {tr("This will remove all Twitch auto-roles from this server.")}
            </p>
            {!showDisableConfirm ? (
              <button
                onClick={() => setShowDisableConfirm(true)}
                className="mt-3 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700"
              >
                {tr("Disable Twitch Integration")}
              </button>
            ) : (
              <div className="mt-3 flex items-center gap-3">
                <button
                  onClick={() => setShowDisableConfirm(false)}
                  className="rounded-lg bg-dark-800 px-4 py-2 text-sm font-medium text-slate-300 transition-colors hover:bg-dark-700"
                >
                  {tr("Cancel")}
                </button>
                <button
                  onClick={handleDisable}
                  disabled={loading}
                  className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {loading ? tr("Disabling...") : tr("Yes, Disable")}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

// ---- Chat Bridge Section ----

function BridgeSection({ guildId }: { guildId: string }) {
  const guild = useGuildStore((s) => s.guilds.find((g) => g.id === guildId));
  const allChannels = useGuildStore((s) => s.channels);
  const channels = allChannels[guildId] ?? [];
  const textChannels = channels.filter((c) => c.type === "text");
  const hasBridge = !!guild?.bridgeChannelId;
  const bridgeChannel = channels.find((c) => c.id === guild?.bridgeChannelId);

  const [selectedChannel, setSelectedChannel] = useState(guild?.bridgeChannelId || "");
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState("");

  async function handleSetBridge() {
    if (!selectedChannel) return;
    setLoading(true);
    setFeedback("");
    try {
      await api.setBridgeChannel(guildId, selectedChannel);
      await useGuildStore.getState().loadGuilds();
      setFeedback(tr("Chat bridge enabled!"));
    } catch (err) {
      setFeedback(errorText(err, tr("Failed to set bridge")));
    } finally {
      setLoading(false);
    }
  }

  async function handleClearBridge() {
    setLoading(true);
    setFeedback("");
    try {
      await api.clearBridgeChannel(guildId);
      await useGuildStore.getState().loadGuilds();
      setSelectedChannel("");
      setFeedback(tr("Chat bridge disabled."));
    } catch (err) {
      setFeedback(errorText(err, tr("Failed to clear bridge")));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-300">
        {tr("Chat Bridge")}
      </h3>
      <div className="rounded-lg border border-dark-700 bg-dark-800/50 p-4">
        <p className="mb-3 text-xs text-slate-400">
          {tr("Bridge a text channel with your Twitch chat. Messages from Twitch viewers appear in the channel, and messages from Nexe users are sent to Twitch.")}
        </p>

        {hasBridge ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 rounded-lg bg-[#9146FF]/10 border border-[#9146FF]/20 px-3 py-2">
              <span className="rounded px-1.5 py-0.5 text-[0.625rem] font-bold uppercase text-white" style={{ backgroundColor: "#9146FF" }}>
                TWITCH
              </span>
              <span className="text-sm text-slate-200">
                #{bridgeChannel?.name || tr("unknown")}
              </span>
              <svg viewBox="0 0 24 24" className="ml-1 h-4 w-4 text-green-400 fill-current">
                <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
              </svg>
            </div>
            <button
              onClick={handleClearBridge}
              disabled={loading}
              className="rounded-lg bg-dark-700 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-dark-600 disabled:opacity-50"
            >
              {loading ? tr("Disabling...") : tr("Disable Bridge")}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <Select
              value={selectedChannel}
              onChange={setSelectedChannel}
              placeholder={tr("Select a channel...")}
              options={textChannels.map((ch) => ({ value: ch.id, label: `#${ch.name}` }))}
              accentClass="border-[#9146FF]"
            />
            <button
              onClick={handleSetBridge}
              disabled={loading || !selectedChannel}
              className="rounded-lg px-4 py-2 text-sm font-semibold text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ backgroundColor: "#9146FF" }}
            >
              {loading ? tr("Enabling...") : tr("Enable Chat Bridge")}
            </button>
          </div>
        )}

        {feedback && (
          <p className="mt-2 text-xs text-slate-400">{feedback}</p>
        )}
      </div>
    </div>
  );
}

// ---- Danger Zone Tab ----

function DangerZoneTab({ guildId, onClose }: { guildId: string; onClose: () => void }) {
  const guild = useGuildStore((s) => s.guilds.find((g) => g.id === guildId));
  const user = useAuthStore((s) => s.user);
  const deleteGuildStore = useGuildStore((s) => s.deleteGuild);
  const leaveGuildStore = useGuildStore((s) => s.leaveGuild);

  const isOwner = guild?.ownerId === user?.id;
  const [showConfirm, setShowConfirm] = useState(false);

  const actionLabel = isOwner ? tr("Delete Server") : tr("Leave Server");

  async function handleConfirm() {
    if (isOwner) {
      await deleteGuildStore(guildId);
    } else {
      await leaveGuildStore(guildId);
    }
    onClose();
  }

  return (
    <>
      <h2 className="mb-6 text-xl font-bold text-red-400">{tr("Danger Zone")}</h2>
      <div className="rounded-lg border border-red-500/20 bg-red-500/5 p-5">
        <h3 className="text-sm font-semibold text-slate-200">{actionLabel}</h3>
        <p className="mt-1 text-sm text-slate-400">
          {isOwner
            ? tr("Permanently delete this server and all its data. This action cannot be undone.")
            : tr("Leave this server. You will lose access to all channels and messages.")}
        </p>
        <Button variant="danger" onClick={() => setShowConfirm(true)} className="mt-4">
          {actionLabel}
        </Button>
      </div>
      <ConfirmDialog
        open={showConfirm}
        onClose={() => setShowConfirm(false)}
        onConfirm={handleConfirm}
        title={actionLabel}
        description={isOwner
          ? tr("This will permanently delete this server and all its data. This action cannot be undone.")
          : tr("You will lose access to all channels and messages in this server.")}
        confirmLabel={isOwner ? tr("Yes, Delete Server") : tr("Yes, Leave Server")}
        confirmText={isOwner ? guild?.name : undefined}
      />
    </>
  );
}
