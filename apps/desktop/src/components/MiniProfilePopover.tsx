import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, type UserProfile, type UserBadge, type StreamStatus } from "../lib/api";
import { useAuthStore } from "../stores/auth";
import { useGuildStore } from "../stores/guild";
import { hasPermission, computePermissions, Permissions } from "../lib/permissions";
import { Skeleton } from "@nexe/ui";
import { userColor, formatJoinDate as formatDate } from "../lib/utils";
import PresenceDot from "./PresenceDot";
import { locale, tr } from "../i18n";
import { uiScale } from "../lib/appearance";

// Extended profile type — backend may include twitch fields
interface UserProfileWithTwitch extends UserProfile {
  twitchId?: string;
  twitchLogin?: string;
}

type ModAction = "kick" | "ban" | "timeout" | "warn" | null;

function formatUptime(startedAt: string): string {
  const ms = Date.now() - new Date(startedAt).getTime();
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remainMins = mins % 60;
  return `${hrs}h ${remainMins}m`;
}

const TIMEOUT_OPTIONS = [
  { label: "1 min", value: 60 },
  { label: "5 min", value: 300 },
  { label: tr("1 hour"), value: 3600 },
  { label: tr("1 day"), value: 86400 },
];

interface Props {
  userId: string;
  x: number;
  y: number;
  streamStatus?: StreamStatus;
  onClose: () => void;
  onViewFull?: () => void;
}

export default function MiniProfilePopover({ userId, x, y, streamStatus, onClose, onViewFull }: Props) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const cardRef = useRef<HTMLDivElement>(null);
  const color = userColor(userId);
  const presence = useGuildStore((s) => s.presenceMap[userId]);

  const currentUser = useAuthStore((s) => s.user);
  const activeGuildId = useGuildStore((s) => s.activeGuildId);
  const guilds = useGuildStore((s) => s.guilds);
  const allRoles = useGuildStore((s) => s.roles);
  const memberRolesMap = useGuildStore((s) => s.memberRoles);
  const isOwnProfile = currentUser?.id === userId;

  // Permission checking
  const guildRoles = (activeGuildId ? allRoles[activeGuildId] : undefined) ?? [];
  const activeGuild = guilds.find((g) => g.id === activeGuildId);
  const isOwner = activeGuild?.ownerId === currentUser?.id;
  const currentUserRoleIds = memberRolesMap[currentUser?.id ?? ""] || [];
  const myPerms = computePermissions(currentUserRoleIds, guildRoles);
  const canKick = isOwner || hasPermission(myPerms, Permissions.KICK_MEMBERS);
  const canBan = isOwner || hasPermission(myPerms, Permissions.BAN_MEMBERS);
  const canTimeout = isOwner || hasPermission(myPerms, Permissions.TIMEOUT_MEMBERS);
  const canManageRoles = isOwner || hasPermission(myPerms, Permissions.MANAGE_ROLES);
  const hasAnyModPerm = canKick || canBan || canTimeout;

  // Check if target user is the guild owner — nobody can mod the owner
  const isTargetOwner = activeGuild?.ownerId === userId;

  // Target user's roles
  const targetRoleIds = memberRolesMap[userId] || [];
  const targetRoles = guildRoles.filter((r) => targetRoleIds.includes(r.id) && !r.isDefault);
  // availableRoles no longer needed — using toggle chips instead

  // Role management state
  const [showRolePanel, setShowRolePanel] = useState(false);
  const [roleSearch, setRoleSearch] = useState("");
  const [roleLoading, setRoleLoading] = useState<string | null>(null); // roleId being toggled

  // All non-default roles, filtered by search
  const allAssignableRoles = guildRoles.filter((r) => !r.isDefault);
  const filteredRoles = roleSearch.trim()
    ? allAssignableRoles.filter((r) => r.name.toLowerCase().includes(roleSearch.toLowerCase()))
    : allAssignableRoles;

  async function handleToggleRole(roleId: string) {
    if (!activeGuildId) return;
    const hasRole = targetRoleIds.includes(roleId);
    setRoleLoading(roleId);
    try {
      if (hasRole) {
        await api.removeRole(activeGuildId, userId, roleId);
        useGuildStore.setState((s) => ({
          memberRoles: {
            ...s.memberRoles,
            [userId]: (s.memberRoles[userId] || []).filter((id) => id !== roleId),
          },
        }));
      } else {
        await api.assignRole(activeGuildId, userId, roleId);
        useGuildStore.setState((s) => ({
          memberRoles: {
            ...s.memberRoles,
            [userId]: [...(s.memberRoles[userId] || []), roleId],
          },
        }));
      }
    } catch (err) {
      console.error("Failed to toggle role:", err);
    } finally {
      setRoleLoading(null);
    }
  }


  // Badges
  const [badges, setBadges] = useState<UserBadge[]>([]);

  // Moderation state
  const [modAction, setModAction] = useState<ModAction>(null);
  const [banReason, setBanReason] = useState("");
  const [warnReason, setWarnReason] = useState("");
  const [timeoutDuration, setTimeoutDuration] = useState(60);
  const [modLoading, setModLoading] = useState(false);

  useEffect(() => {
    let cancel = false;
    api.getProfile(userId).then((p) => { if (!cancel) { setProfile(p); setLoading(false); } }).catch(() => { if (!cancel) setLoading(false); });
    api.getBadges(userId).then((b) => { if (!cancel) setBadges(b ?? []); }).catch(() => {});
    return () => { cancel = true; };
  }, [userId]);

  useEffect(() => {
    const h = (e: MouseEvent) => { if (cardRef.current && !cardRef.current.contains(e.target as Node)) onClose(); };
    const t = setTimeout(() => document.addEventListener("mousedown", h), 10);
    return () => { clearTimeout(t); document.removeEventListener("mousedown", h); };
  }, [onClose]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [onClose]);

  // Reload members after mod action
  async function reloadMembers() {
    if (!activeGuildId) return;
    try {
      const members = await api.getMembers(activeGuildId, 100);
      const list = Array.isArray(members) ? members : [];
      useGuildStore.setState((s) => ({
        members: { ...s.members, [activeGuildId]: list },
      }));
    } catch { /* ignore */ }
  }

  async function handleKick() {
    if (!activeGuildId) return;
    setModLoading(true);
    try {
      await api.kickMember(activeGuildId, userId);
      await reloadMembers();
      onClose();
    } catch (err) {
      console.error("Failed to kick member:", err);
    } finally {
      setModLoading(false);
    }
  }

  async function handleBan() {
    if (!activeGuildId) return;
    setModLoading(true);
    try {
      await api.banMember(activeGuildId, userId, banReason || undefined);
      await reloadMembers();
      onClose();
    } catch (err) {
      console.error("Failed to ban member:", err);
    } finally {
      setModLoading(false);
    }
  }

  async function handleTimeout() {
    if (!activeGuildId) return;
    setModLoading(true);
    try {
      await api.timeoutMember(activeGuildId, userId, timeoutDuration);
      await reloadMembers();
      onClose();
    } catch (err) {
      console.error("Failed to timeout member:", err);
    } finally {
      setModLoading(false);
    }
  }

  async function handleWarn() {
    if (!activeGuildId || !warnReason.trim()) return;
    setModLoading(true);
    try {
      await api.warnMember(activeGuildId, userId, warnReason.trim());
      onClose();
    } catch (err) {
      console.error("Failed to warn member:", err);
    } finally {
      setModLoading(false);
    }
  }

  // Se mide la tarjeta real: su alto depende del directo, los roles y los permisos.
  const [height, setHeight] = useState(340);
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const measure = () => setHeight(card.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    return () => observer.disconnect();
  }, []);

  const W = 300 * uiScale(), H = height, M = 12;
  let left = x + 8, top = y - 40;
  if (typeof window !== "undefined") {
    if (left + W + M > window.innerWidth) left = x - W - 8;
    if (left < M) left = M;
    if (top + H + M > window.innerHeight) top = window.innerHeight - H - M;
    if (top < M) top = M;
  }

  const accent = profile?.accentColor || color;
  const displayName = profile?.displayName || profile?.username || tr("User");
  const username = profile?.username || "unknown";
  const level = profile?.level ?? 1;

  return (
    <div
      ref={cardRef}
      className="fixed z-modal overflow-x-hidden overflow-y-auto rounded-lg shadow-popover animate-scale-in"
      style={{ left, top, width: W, maxHeight: `calc(100vh - ${M * 2}px)`, backgroundColor: "#111827", border: "1px solid #1e293b" }}
    >
      {/* Banner */}
      {profile?.bannerUrl ? (
        <img src={profile.bannerUrl} alt={tr("Banner")} className="h-16 w-full object-cover" />
      ) : (
        <div className="h-16" style={{ backgroundColor: accent }} />
      )}

      {/* Avatar area */}
      <div className="relative px-4">
        <div className="relative -mt-8 inline-block">
          {profile?.avatarUrl ? (
            <img
              src={profile.avatarUrl}
              alt={displayName}
              className="h-16 w-16 rounded-full object-cover"
              style={{ border: "4px solid #111827" }}
            />
          ) : (
            <div
              className="flex h-16 w-16 items-center justify-center rounded-full text-xl font-bold text-white"
              style={{ backgroundColor: accent, border: "4px solid #111827" }}
            >
              {loading ? "..." : displayName.charAt(0).toUpperCase()}
            </div>
          )}
          {/* Online dot */}
          <PresenceDot status={presence} size="card" ring="#111827" />
        </div>
      </div>

      {/* Info */}
      <div className="px-4 pb-4 pt-2">
        {loading ? (
          <div className="space-y-2">
            <Skeleton className="h-5 w-28" />
            <Skeleton className="h-3 w-20" />
          </div>
        ) : profile ? (
          <>
            {/* Name */}
            <div className="mb-3">
              <div className="flex items-center gap-1.5">
                <h3 className="text-base font-bold text-white">{displayName}</h3>
                {profile.userId && (profile as UserProfileWithTwitch).twitchId && (
                  <span title={tr("Twitch linked")}>
                    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 fill-[#9146FF]">
                      <path d="M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0 1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714z" />
                    </svg>
                  </span>
                )}
              </div>
              <p className="text-[0.8125rem] text-slate-400">@{username}</p>
            </div>

            {/* Separator */}
            <div className="mb-3 h-px bg-slate-700/50" />

            {/* About me */}
            {profile.bio && (
              <div className="mb-3">
                <p className="mb-1 text-[0.6875rem] font-bold uppercase text-slate-400">{tr("About Me")}</p>
                <p className="text-[0.8125rem] leading-relaxed text-slate-300 line-clamp-3">{profile.bio}</p>
              </div>
            )}

            {/* Member since */}
            <div className="mb-3">
              <p className="mb-1 text-[0.6875rem] font-bold uppercase text-slate-400">{tr("Member Since")}</p>
              <p className="text-[0.8125rem] text-slate-300">{formatDate(profile.createdAt)}</p>
            </div>

            {/* Level */}
            <div className="mb-3 flex items-center gap-2">
              <div
                className="flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[0.6875rem] font-semibold text-white"
                style={{ backgroundColor: accent + "33", color: accent }}
              >
                <svg className="h-3 w-3" viewBox="0 0 20 20" fill="currentColor">
                  <path d="M10 1l2.39 6.26H19l-5.3 3.98L15.69 18 10 14.27 4.31 18l1.99-6.76L1 7.26h6.61z" />
                </svg>
                {tr("Level {n}", { n: level })}
              </div>
            </div>

            {/* Badges */}
            {badges.length > 0 && (
              <div className="mb-3">
                <p className="mb-1 text-[0.6875rem] font-bold uppercase text-slate-400">{tr("Badges")}</p>
                <div className="flex flex-wrap gap-1.5">
                  {badges.map((badge) => (
                    <span
                      key={badge.id}
                      title={badge.description || badge.name}
                      className="flex items-center gap-1 rounded-full bg-slate-800 px-2 py-0.5 text-[0.6875rem] font-medium text-slate-300"
                    >
                      <BadgeIcon iconUrl={badge.iconUrl} />
                      {badge.name}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Stream Preview */}
            {streamStatus?.live && (
              <div className="mb-3">
                <p className="mb-1.5 flex items-center gap-1.5 text-[0.6875rem] font-bold uppercase text-red-400"><span className="h-2 w-2 rounded-full bg-red-500" />{tr("Live")}</p>
                <a
                  href={`https://twitch.tv/${(profile as UserProfileWithTwitch)?.twitchLogin || ""}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block overflow-hidden rounded-lg border border-dark-700 transition-all hover:border-purple-500/50 hover:shadow-lg hover:shadow-purple-500/10"
                >
                  {streamStatus.thumbnail && (
                    <img
                      src={streamStatus.thumbnail.replace("{width}", "440").replace("{height}", "248")}
                      alt={tr("Stream")}
                      className="w-full object-cover"
                    />
                  )}
                  <div className="bg-dark-800 px-2.5 py-2">
                    <p className="truncate text-[0.75rem] font-medium text-slate-200">{streamStatus.title}</p>
                    <div className="mt-0.5 flex items-center gap-2 text-[0.6875rem] text-slate-400">
                      <span className="min-w-0 truncate" title={streamStatus.game}>{streamStatus.game}</span>
                      {streamStatus.viewers !== undefined && (
                        <>
                          <span>·</span>
                          <span className="shrink-0">{tr("{n} viewers", { n: streamStatus.viewers.toLocaleString(locale) })}</span>
                        </>
                      )}
                      {streamStatus.startedAt && (
                        <>
                          <span>·</span>
                          <span className="shrink-0">{formatUptime(streamStatus.startedAt)}</span>
                        </>
                      )}
                    </div>
                  </div>
                </a>
              </div>
            )}

            {/* Message (open DM) */}
            {!isOwnProfile && (
              <button
                onClick={async () => {
                  const { useDMStore } = await import("../stores/dm");
                  const { useGuildStore: gs } = await import("../stores/guild");
                  gs.setState({ activeGuildId: null, activeChannelId: null });
                  await useDMStore.getState().openDM(userId);
                  onClose();
                }}
                className="mt-1 w-full rounded-md bg-dark-600 py-2 text-[0.8125rem] font-semibold text-slate-200 transition-colors hover:bg-dark-500"
              >
                {tr("Message")}
              </button>
            )}

            {/* View Full Profile */}
            {onViewFull && (
              <button
                onClick={onViewFull}
                className="mt-1 w-full rounded-md bg-nexe-600 py-2 text-[0.8125rem] font-semibold text-white transition-colors hover:bg-nexe-500"
              >
                {tr("View Full Profile")}
              </button>
            )}

            {/* Roles */}
            {activeGuildId && canManageRoles && !isOwnProfile && (
              <>
                <div className="mt-3 h-px bg-slate-700/50" />
                <div className="mt-2" onMouseDown={(e) => e.stopPropagation()}>
                  <div className="flex items-center justify-between mb-1.5">
                    <p className="text-[0.6875rem] font-bold uppercase text-slate-400">{tr("Roles")}</p>
                    {allAssignableRoles.length > 0 && (
                      <button
                        onClick={(e) => { e.stopPropagation(); setShowRolePanel((v) => !v); setRoleSearch(""); }}
                        className="text-[0.6875rem] font-medium text-nexe-400 hover:text-nexe-300 transition-colors"
                      >
                        {showRolePanel ? tr("Done") : tr("Manage")}
                      </button>
                    )}
                  </div>

                  {/* Current roles as pills (always visible) */}
                  {targetRoles.length > 0 && !showRolePanel && (
                    <div className="flex flex-wrap gap-1">
                      {targetRoles.map((role) => (
                        <span
                          key={role.id}
                          className="rounded-full px-2 py-0.5 text-[0.6875rem] font-medium"
                          style={{
                            backgroundColor: (role.color || "#99AAB5") + "22",
                            color: role.color || "#99AAB5",
                          }}
                        >
                          {role.name}
                        </span>
                      ))}
                    </div>
                  )}
                  {targetRoles.length === 0 && !showRolePanel && (
                    <p className="text-[0.6875rem] text-slate-500">{tr("No roles")}</p>
                  )}

                  {/* Toggle chips panel */}
                  {showRolePanel && (
                    <div className="mt-1">
                      {/* Search — only if more than 5 roles */}
                      {allAssignableRoles.length > 5 && (
                        <input
                          type="text"
                          value={roleSearch}
                          onChange={(e) => setRoleSearch(e.target.value)}
                          placeholder={tr("Search roles...")}
                          className="mb-2 w-full rounded-md border border-dark-700 bg-dark-800 px-2.5 py-1.5 text-[0.75rem] text-slate-200 outline-none placeholder:text-slate-600 focus:border-nexe-500"
                          autoFocus
                        />
                      )}

                      {/* Role chips grid */}
                      <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                        {filteredRoles.length === 0 ? (
                          <p className="text-[0.6875rem] text-slate-500 py-1">{tr("No roles found")}</p>
                        ) : (
                          filteredRoles.map((role) => {
                            const isAssigned = targetRoleIds.includes(role.id);
                            const isToggling = roleLoading === role.id;
                            const c = role.color || "#99AAB5";
                            return (
                              <button
                                key={role.id}
                                onClick={(e) => { e.stopPropagation(); handleToggleRole(role.id); }}
                                disabled={isToggling}
                                className="flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.6875rem] font-medium transition-all disabled:opacity-50"
                                style={isAssigned ? {
                                  backgroundColor: c + "33",
                                  color: c,
                                  border: `1.5px solid ${c}88`,
                                } : {
                                  backgroundColor: "transparent",
                                  color: "#94a3b8",
                                  border: "1.5px solid #334155",
                                }}
                              >
                                <span
                                  className="h-2 w-2 shrink-0 rounded-full"
                                  style={{ backgroundColor: c }}
                                />
                                {role.name}
                                {isAssigned && (
                                  <svg className="h-2.5 w-2.5" fill="currentColor" viewBox="0 0 20 20">
                                    <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                                  </svg>
                                )}
                                {isToggling && (
                                  <div className="h-2.5 w-2.5 animate-spin rounded-full border border-current border-t-transparent" />
                                )}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}

            {/* Moderation Actions — hidden for own profile and guild owner */}
            {!isOwnProfile && !isTargetOwner && activeGuildId && hasAnyModPerm && (
              <>
                <div className="mt-3 h-px bg-slate-700/50" />
                {modAction === null ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {(canKick || canBan) && (
                      <button
                        onClick={() => setModAction("warn")}
                        className="flex-1 rounded-md py-1.5 text-[0.75rem] font-medium text-amber-400 transition-colors hover:bg-amber-500/10"
                      >
                        {tr("Warn")}
                      </button>
                    )}
                    {canKick && (
                      <button
                        onClick={() => setModAction("kick")}
                        className="flex-1 rounded-md py-1.5 text-[0.75rem] font-medium text-orange-400 transition-colors hover:bg-orange-500/10"
                      >
                        {tr("Kick")}
                      </button>
                    )}
                    {canBan && (
                      <button
                        onClick={() => setModAction("ban")}
                        className="flex-1 rounded-md py-1.5 text-[0.75rem] font-medium text-red-400 transition-colors hover:bg-red-500/10"
                      >
                        {tr("Ban")}
                      </button>
                    )}
                    {canTimeout && (
                      <button
                        onClick={() => setModAction("timeout")}
                        className="flex-1 rounded-md py-1.5 text-[0.75rem] font-medium text-yellow-400 transition-colors hover:bg-yellow-500/10"
                      >
                        {tr("Timeout")}
                      </button>
                    )}
                  </div>
                ) : modAction === "warn" ? (
                  <div className="mt-2">
                    <p className="text-[0.75rem] text-slate-400">{tr("Warn this user:")}</p>
                    <input
                      type="text"
                      value={warnReason}
                      onChange={(e) => setWarnReason(e.target.value)}
                      placeholder={tr("Reason for warning")}
                      className="mt-1.5 w-full rounded bg-dark-800 px-2 py-1 text-[0.75rem] text-slate-200 outline-none ring-1 ring-slate-700 focus:ring-amber-500/50"
                      autoFocus
                      onKeyDown={(e) => { if (e.key === "Enter") handleWarn(); }}
                    />
                    <div className="mt-2 flex gap-2">
                      <button
                        onClick={handleWarn}
                        disabled={modLoading || !warnReason.trim()}
                        className="flex-1 rounded-md bg-amber-600 py-1.5 text-[0.75rem] font-medium text-white transition-colors hover:bg-amber-700 disabled:opacity-50"
                      >
                        {modLoading ? "..." : tr("Warn")}
                      </button>
                      <button
                        onClick={() => { setModAction(null); setWarnReason(""); }}
                        className="flex-1 rounded-md py-1.5 text-[0.75rem] font-medium text-slate-400 transition-colors hover:bg-slate-700/50"
                      >
                        {tr("Cancel")}
                      </button>
                    </div>
                  </div>
                ) : modAction === "kick" ? (
                  <div className="mt-2">
                    <p className="text-[0.75rem] text-slate-400">{tr("Kick this user from the server?")}</p>
                    <div className="mt-2 flex gap-2">
                      <button
                        onClick={handleKick}
                        disabled={modLoading}
                        className="flex-1 rounded-md bg-orange-600 py-1.5 text-[0.75rem] font-medium text-white transition-colors hover:bg-orange-700 disabled:opacity-50"
                      >
                        {modLoading ? "..." : tr("Yes, Kick")}
                      </button>
                      <button
                        onClick={() => setModAction(null)}
                        className="flex-1 rounded-md py-1.5 text-[0.75rem] font-medium text-slate-400 transition-colors hover:bg-slate-700/50"
                      >
                        {tr("Cancel")}
                      </button>
                    </div>
                  </div>
                ) : modAction === "ban" ? (
                  <div className="mt-2">
                    <p className="text-[0.75rem] text-slate-400">{tr("Ban this user from the server?")}</p>
                    <input
                      type="text"
                      value={banReason}
                      onChange={(e) => setBanReason(e.target.value)}
                      placeholder={tr("Reason (optional)")}
                      className="mt-1.5 w-full rounded bg-dark-800 px-2 py-1 text-[0.75rem] text-slate-200 outline-none ring-1 ring-slate-700 focus:ring-red-500/50"
                    />
                    <div className="mt-2 flex gap-2">
                      <button
                        onClick={handleBan}
                        disabled={modLoading}
                        className="flex-1 rounded-md bg-red-600 py-1.5 text-[0.75rem] font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-50"
                      >
                        {modLoading ? "..." : tr("Yes, Ban")}
                      </button>
                      <button
                        onClick={() => { setModAction(null); setBanReason(""); }}
                        className="flex-1 rounded-md py-1.5 text-[0.75rem] font-medium text-slate-400 transition-colors hover:bg-slate-700/50"
                      >
                        {tr("Cancel")}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-2">
                    <p className="text-[0.75rem] text-slate-400">{tr("Timeout duration:")}</p>
                    <div className="mt-1.5 grid grid-cols-2 gap-1">
                      {TIMEOUT_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          onClick={() => setTimeoutDuration(opt.value)}
                          className={`rounded px-2 py-1 text-[0.6875rem] font-medium transition-colors ${
                            timeoutDuration === opt.value
                              ? "bg-yellow-500/20 text-yellow-400 ring-1 ring-yellow-500/40"
                              : "text-slate-400 hover:bg-slate-700/50"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    <div className="mt-2 flex gap-2">
                      <button
                        onClick={handleTimeout}
                        disabled={modLoading}
                        className="flex-1 rounded-md bg-yellow-600 py-1.5 text-[0.75rem] font-medium text-white transition-colors hover:bg-yellow-700 disabled:opacity-50"
                      >
                        {modLoading ? "..." : tr("Timeout")}
                      </button>
                      <button
                        onClick={() => setModAction(null)}
                        className="flex-1 rounded-md py-1.5 text-[0.75rem] font-medium text-slate-400 transition-colors hover:bg-slate-700/50"
                      >
                        {tr("Cancel")}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        ) : (
          <p className="text-sm text-red-400">{tr("Failed to load profile")}</p>
        )}
      </div>
    </div>
  );
}

// Badge icon — uses known icon slugs or falls back to a star
const BADGE_ICONS: Record<string, string> = {
  early_adopter: "M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z",
  streamer: "M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0 1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714z",
  developer: "M9.4 16.6L4.8 12l4.6-4.6L8 6l-6 6 6 6 1.4-1.4zm5.2 0l4.6-4.6-4.6-4.6L16 6l6 6-6 6-1.4-1.4z",
};

function BadgeIcon({ iconUrl }: { iconUrl: string }) {
  // If iconUrl is a known slug, render inline SVG
  const path = BADGE_ICONS[iconUrl];
  if (path) {
    return (
      <svg className="h-3 w-3 shrink-0" viewBox="0 0 24 24" fill="currentColor">
        <path d={path} />
      </svg>
    );
  }
  // If it's an actual URL, render an image
  if (iconUrl.startsWith("http")) {
    return <img src={iconUrl} alt="" className="h-3 w-3 shrink-0 rounded-sm" />;
  }
  // Fallback star
  return (
    <svg className="h-3 w-3 shrink-0" viewBox="0 0 20 20" fill="currentColor">
      <path d="M10 1l2.39 6.26H19l-5.3 3.98L15.69 18 10 14.27 4.31 18l1.99-6.76L1 7.26h6.61z" />
    </svg>
  );
}
