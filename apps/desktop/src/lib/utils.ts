import type { Role } from "./api";
import { locale, tr } from "../i18n";

// ── Status ──

export const statusColors: Record<string, string> = {
  online: "bg-green-500",
  idle: "bg-yellow-500",
  dnd: "bg-red-500",
  offline: "bg-slate-500",
  invisible: "bg-slate-500",
};

export const statusLabels: Record<string, string> = {
  online: tr("Online"),
  idle: tr("Idle"),
  dnd: tr("Do Not Disturb"),
  invisible: tr("Invisible"),
  offline: tr("Offline"),
};

// ── Dates ──

const relative = new Intl.RelativeTimeFormat(locale, { numeric: "always", style: "narrow" });

/** "5 min ago", in the language of the app. */
export function timeAgo(iso: string): string {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return tr("now");
  if (mins < 60) return relative.format(-mins, "minute");
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return relative.format(-hrs, "hour");
  const days = Math.floor(hrs / 24);
  return days < 30 ? relative.format(-days, "day") : relative.format(-Math.floor(days / 30), "month");
}

// ── Mentions ──

const MENTION = /<@(&?)([0-9a-f-]{36})>/g;

/** People mentioned in a text. */
export function mentionedUsers(text: string): string[] {
  return [...text.matchAll(MENTION)].filter((m) => !m[1]).map((m) => m[2]);
}

/** The text as somebody would read it, with names instead of ids. */
export function readableMentions(text: string, usernames: Record<string, string>, roles: Role[] = []): string {
  return text.replace(MENTION, (_, role: string, id: string) =>
    `@${role ? roles.find((r) => r.id === id)?.name ?? tr("role") : usernames[id] ?? tr("User")}`);
}

// ── Colors ──

const USER_COLORS = [
  "#a78bfa", "#34d399", "#f472b6", "#60a5fa", "#fbbf24",
  "#fb923c", "#c084fc", "#2dd4bf", "#f87171", "#a3e635",
];

/** Deterministic color based on userId hash */
export function userColor(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = ((hash << 5) - hash + userId.charCodeAt(i)) | 0;
  }
  return USER_COLORS[Math.abs(hash) % USER_COLORS.length];
}

/** Returns the color of the user's highest-position role, or undefined if none */
export function getRoleColor(
  userId: string,
  memberRoles: Record<string, string[]>,
  roles: Role[],
): string | undefined {
  const userRoleIds = memberRoles[userId];
  if (!userRoleIds || userRoleIds.length === 0) return undefined;

  const colored = roles
    .filter((r) => userRoleIds.includes(r.id) && r.color)
    .sort((a, b) => b.position - a.position);

  return colored.length > 0 ? colored[0].color : undefined;
}

// ── Timestamps ──

export function formatTimestamp(iso: string): string {
  try {
    const date = new Date(iso);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMin = Math.floor(diffMs / 60000);

    if (diffMin < 1) return tr("Just now");
    if (diffMin < 60) return tr("{n}m ago", { n: diffMin });

    const time = date.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
    const isToday = date.toDateString() === now.toDateString();
    if (isToday) {
      return tr("Today at {time}", { time });
    }

    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    if (date.toDateString() === yesterday.toDateString()) {
      return tr("Yesterday at {time}", { time });
    }

    const day = date.toLocaleDateString(locale, {
      month: "short",
      day: "numeric",
      year: date.getFullYear() !== now.getFullYear() ? "numeric" : undefined,
    });
    return tr("{date} at {time}", { date: day, time });
  } catch {
    return "";
  }
}

export function formatJoinDate(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

// ── Clipboard ──

function fallbackCopy(text: string) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.left = "-9999px";
  document.body.appendChild(ta);
  ta.select();
  document.execCommand("copy");
  document.body.removeChild(ta);
}

export function copyToClipboard(text: string) {
  if (navigator.clipboard) {
    navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
  } else {
    fallbackCopy(text);
  }
}
