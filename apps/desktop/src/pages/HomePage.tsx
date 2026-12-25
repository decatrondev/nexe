import { useCallback, useEffect, useRef, useState } from "react";
import ServerSidebar from "../components/ServerSidebar";
import ChannelList from "../components/ChannelList";
import ChatArea from "../components/ChatArea";
import VoiceView from "../components/VideoGrid";
import MemberList from "../components/MemberList";
import CreateGuildModal from "../components/CreateGuildModal";
import JoinServerModal from "../components/JoinServerModal";
import FloatingVoice from "../components/FloatingVoice";
import IncomingCall from "../components/IncomingCall";
import ScreenSharePicker from "../components/ScreenSharePicker";
import ProfileModal from "../components/ProfileModal";
import FriendsPage from "../components/FriendsPage";
import DMSidebar from "../components/DMSidebar";
import DMChat from "../components/DMChat";
import DMRequestsPage from "../components/DMRequestsPage";
import ActiveNowPanel from "../components/ActiveNowPanel";
import { uiScale } from "../lib/appearance";
import DiscoveryPage from "../components/DiscoveryPage";
import { useGuildStore } from "../stores/guild";
import { useAuthStore } from "../stores/auth";
import { useVoiceStore } from "../stores/voice";
import { useRelationshipStore } from "../stores/relationships";
import { useDMStore } from "../stores/dm";
import { nexeWS } from "../lib/websocket";
import { API_URL } from "../lib/config";
import { api, type Message, type VoiceState, type AppNotification, type Relationship, type DMChannel, type DMMessage } from "../lib/api";
import { tr } from "../i18n";

function hexToRgb(hex: string): string {
  const h = hex.replace("#", "");
  const r = parseInt(h.substring(0, 2), 16);
  const g = parseInt(h.substring(2, 4), 16);
  const b = parseInt(h.substring(4, 6), 16);
  return `${r}, ${g}, ${b}`;
}

// ── Resize Handle ──
function ResizeHandle({ side, onResize }: { side: "left" | "right"; onResize: (delta: number) => void }) {
  const dragging = useRef(false);
  const lastX = useRef(0);

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    dragging.current = true;
    lastX.current = e.clientX;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const onMouseMove = (ev: MouseEvent) => {
      if (!dragging.current) return;
      const delta = ev.clientX - lastX.current;
      lastX.current = ev.clientX;
      onResize(side === "left" ? delta : -delta);
    };

    const onMouseUp = () => {
      dragging.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }, [onResize, side]);

  return (
    <div
      onMouseDown={onMouseDown}
      className="group relative z-sticky w-0 shrink-0 cursor-col-resize"
    >
      <div className="absolute inset-y-0 -left-px w-[3px] bg-transparent transition-colors group-hover:bg-nexe-500/50 group-active:bg-nexe-500" />
    </div>
  );
}

function WelcomeScreen({ onCreateServer }: { onCreateServer: () => void }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center justify-center bg-dark-850">
      <div className="text-center max-w-md">
        <h1 className="text-3xl font-bold text-slate-100">
          {tr("Welcome to")}{" "}<span className="text-nexe-500">Nexe</span>
        </h1>
        <p className="mt-4 text-sm text-slate-400 leading-relaxed">
          {tr("You don't have any servers yet. Create your first server to start chatting with friends and communities.")}
        </p>
        <button
          onClick={onCreateServer}
          className="mt-6 rounded-lg bg-nexe-500 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-nexe-600"
        >
          {tr("Create Your First Server")}
        </button>
      </div>
    </div>
  );
}

/** Shows VoiceView when in a DM call on the active DM, otherwise DMChat */
function DMChatOrCall() {
  const activeCall = useVoiceStore((s) => s.activeCall);
  const activeDMChannelId = useDMStore((s) => s.activeChannelId);
  const isDMCallOnThis = activeCall?.type === "dm" && activeCall.channelId === activeDMChannelId && activeCall.status !== "connecting";

  if (isDMCallOnThis) {
    return <VoiceView />;
  }
  return <DMChat />;
}

/** Shows VoiceView when viewing active voice/call channel, otherwise ChatArea */
function VoiceViewOrChat({ showMembers, onToggleMembers }: { showMembers: boolean; onToggleMembers: () => void }) {
  const activeChannelId = useGuildStore((s) => s.activeChannelId);
  const activeGuildId = useGuildStore((s) => s.activeGuildId);
  const channels = useGuildStore((s) => s.channels);
  const activeCall = useVoiceStore((s) => s.activeCall);

  const guildChannels = activeGuildId ? channels[activeGuildId] : undefined;
  const activeChannel = guildChannels?.find((c) => c.id === activeChannelId);
  const isVoiceChannel = activeChannel?.type === "voice";
  const isGuildVoiceConnected = activeCall?.type === "guild" && activeCall.channelId === activeChannelId && activeCall.guildId === activeGuildId;
  const showVoiceView = !!(isVoiceChannel && isGuildVoiceConnected);

  if (showVoiceView) {
    return <VoiceView />;
  }

  return <ChatArea showMembers={showMembers} onToggleMembers={onToggleMembers} />;
}

export default function HomePage() {
  const loadGuilds = useGuildStore((s) => s.loadGuilds);
  const guilds = useGuildStore((s) => s.guilds);
  const activeGuildId = useGuildStore((s) => s.activeGuildId);
  const loading = useGuildStore((s) => s.loading);
  const user = useAuthStore((s) => s.user);
  const token = useAuthStore((s) => s.token);
  const activeChannelId = useGuildStore((s) => s.activeChannelId);
  const allChannels = useGuildStore((s) => s.channels);
  const activeCall = useVoiceStore((s) => s.activeCall);
  const activeChannelObj = activeGuildId ? allChannels[activeGuildId]?.find((c) => c.id === activeChannelId) : undefined;
  const activeDMChannelId = useDMStore((s) => s.activeChannelId);
  const isInVoiceView = activeChannelObj?.type === "voice" && activeCall?.type === "guild" && activeCall.channelId === activeChannelId;

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [globalProfileUserId, setGlobalProfileUserId] = useState<string | null>(null);

  // Global listener for "View Profile" from context menus
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.userId) setGlobalProfileUserId(detail.userId);
    };
    window.addEventListener("nexe:open-profile", handler);
    return () => window.removeEventListener("nexe:open-profile", handler);
  }, []);
  const [showMembers, setShowMembers] = useState(() => {
    const saved = localStorage.getItem("nexe:showMembers");
    return saved !== null ? saved === "true" : true;
  });

  const toggleMembers = useCallback(() => {
    setShowMembers((prev) => {
      const next = !prev;
      localStorage.setItem("nexe:showMembers", String(next));
      return next;
    });
  }, []);

  // Sidebar resize state
  const [channelWidth, setChannelWidth] = useState(() => {
    const saved = localStorage.getItem("nexe:channelWidth");
    return saved ? Number(saved) : 240;
  });
  const [memberWidth, setMemberWidth] = useState(() => {
    const saved = localStorage.getItem("nexe:memberWidth");
    return saved ? Number(saved) : 240;
  });

  const handleChannelResize = useCallback((delta: number) => {
    setChannelWidth((w) => {
      const next = Math.max(180, Math.min(400, w + delta / uiScale()));
      localStorage.setItem("nexe:channelWidth", String(next));
      return next;
    });
  }, []);

  const handleMemberResize = useCallback((delta: number) => {
    setMemberWidth((w) => {
      const next = Math.max(180, Math.min(400, w + delta / uiScale()));
      localStorage.setItem("nexe:memberWidth", String(next));
      return next;
    });
  }, []);

  // Detect ?invite=CODE in URL or localStorage (saved before login redirect)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("invite") || localStorage.getItem("pendingInvite");
    if (code) {
      setInviteCode(code);
      localStorage.removeItem("pendingInvite");
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  useEffect(() => {
    loadGuilds();
    useRelationshipStore.getState().fetchRelationships();
    useDMStore.getState().fetchChannels();
    useDMStore.getState().fetchRequests();
    useDMStore.getState().fetchUnreads();
    // Register current user's username in the guild store
    if (user) {
      useGuildStore.setState((s) => ({
        usernames: { ...s.usernames, [user.id]: user.displayName || user.username },
        avatarMap: user.avatarUrl ? { ...s.avatarMap, [user.id]: user.avatarUrl } : s.avatarMap,
      }));
    }

    // Connect WebSocket
    let heartbeatInterval: ReturnType<typeof setInterval> | null = null;
    let idleTimeout: ReturnType<typeof setTimeout> | null = null;
    let isIdle = false;
    // eslint-disable-next-line @typescript-eslint/no-empty-function
    let resetIdle = () => {};

    const syncOwnStatus = () => {
      api.getMyPresence().then((p) => {
        useGuildStore.getState().applyPresences([p]);
        useAuthStore.setState((s) => ({
          user: s.user ? { ...s.user, status: p.status as "online" | "idle" | "dnd" | "offline" | "invisible" } : null,
        }));
      }).catch(() => {});
    };
    // Friends too: without a server in common no event tells about them.
    const refreshEveryone = () => {
      const people = useRelationshipStore.getState().relationships.flatMap((r) => [r.userId, r.targetId]);
      useGuildStore.getState().refreshPresence(people);
    };

    if (token) {
      // Clear all stale handlers before registering (prevents duplicates on re-mount)
      const events = [
        "MESSAGE_CREATE", "MESSAGE_UPDATE", "MESSAGE_DELETE",
        "GUILD_MEMBER_ADD", "GUILD_MEMBER_REMOVE", "GUILD_MEMBER_UPDATE",
        "CHANNEL_UPDATE", "GUILD_BAN_REMOVE",
        "GUILD_ROLE_CREATE", "GUILD_ROLE_UPDATE", "GUILD_ROLE_DELETE",
        "VOICE_STATE_UPDATE", "PRESENCE_UPDATE", "STREAM_STATUS_UPDATE",
        "NOTIFICATION_CREATE",
        "CATEGORY_CREATE", "CATEGORY_UPDATE", "CATEGORY_DELETE",
      ];
      events.forEach((e) => nexeWS.off(e));

      nexeWS.connect(token);

      nexeWS.on("MESSAGE_CREATE", (data) => {
        const msg = data as Message;

        // Thread message — add to thread messages, update parent indicator
        if (msg.threadId) {
          useGuildStore.setState((s) => {
            const threadMsgs = s.threadMessages[msg.threadId!] || [];
            if (threadMsgs.some((m) => m.id === msg.id)) return s;

            // Update parent message thread info in main chat
            const channelMsgs = s.messages[msg.channelId] || [];
            const updatedChannelMsgs = channelMsgs.map((m) => {
              if (m.id === msg.threadId) {
                const existing = m.thread || { replyCount: 0 };
                return { ...m, thread: { replyCount: existing.replyCount + 1, lastReplyAt: msg.createdAt } };
              }
              return m;
            });

            return {
              threadMessages: { ...s.threadMessages, [msg.threadId!]: [...threadMsgs, msg] },
              messages: { ...s.messages, [msg.channelId]: updatedChannelMsgs },
            };
          });
          return; // Don't add to main chat or increment unread
        }

        // Normal message — existing logic
        useGuildStore.setState((s) => {
          const channelMsgs = s.messages[msg.channelId] || [];
          if (channelMsgs.some((m) => m.id === msg.id)) return s;
          return {
            messages: {
              ...s.messages,
              [msg.channelId]: [...channelMsgs, msg],
            },
          };
        });
        // Resolve username + avatar if unknown
        const { usernames } = useGuildStore.getState();
        if (!usernames[msg.authorId]) {
          api.getProfile(msg.authorId).then((p) => {
            useGuildStore.setState((s) => ({
              usernames: {
                ...s.usernames,
                [msg.authorId]: p?.displayName || p?.username || "User",
              },
              avatarMap: p?.avatarUrl ? { ...s.avatarMap, [msg.authorId]: p.avatarUrl } : s.avatarMap,
            }));
          }).catch(() => {});
        }
        // Increment unread
        const { activeChannelId, messages: storeMsgs } = useGuildStore.getState();
        const currentUserId = useAuthStore.getState().user?.id;
        const channelLoaded = !!storeMsgs[msg.channelId];
        if (msg.channelId !== activeChannelId && msg.authorId !== currentUserId && channelLoaded) {
          useGuildStore.setState((s) => ({
            unreadChannels: {
              ...s.unreadChannels,
              [msg.channelId]: (s.unreadChannels[msg.channelId] || 0) + 1,
            },
          }));
        }
      });

      nexeWS.on("MESSAGE_UPDATE", (data) => {
        const msg = data as Message;
        useGuildStore.setState((s) => {
          const channelMsgs = s.messages[msg.channelId];
          if (!channelMsgs) return s;
          return {
            messages: {
              ...s.messages,
              [msg.channelId]: channelMsgs.map((m) =>
                m.id === msg.id ? msg : m,
              ),
            },
          };
        });
      });

      nexeWS.on("MESSAGE_DELETE", (data) => {
        const { id, channelId } = data as { id: string; channelId: string };
        useGuildStore.setState((s) => {
          const channelMsgs = s.messages[channelId];
          if (!channelMsgs) return s;
          return {
            messages: {
              ...s.messages,
              [channelId]: channelMsgs.filter((m) => m.id !== id),
            },
          };
        });
      });

      nexeWS.on("REACTION_ADD", (data) => {
        const { messageId, channelId, emoji, userId } = data as { messageId: string; channelId: string; emoji: string; userId: string };
        window.dispatchEvent(new CustomEvent("nexe:reaction", { detail: { messageId, channelId, emoji, userId, type: "add" } }));
      });

      nexeWS.on("REACTION_REMOVE", (data) => {
        const { messageId, channelId, emoji, userId } = data as { messageId: string; channelId: string; emoji: string; userId: string };
        window.dispatchEvent(new CustomEvent("nexe:reaction", { detail: { messageId, channelId, emoji, userId, type: "remove" } }));
      });

      nexeWS.on("GUILD_MEMBER_ADD", (data) => {
        const d = data as { userId: string; guildId: string };
        const currentUser = useAuthStore.getState().user;

        // If I just joined a server with Twitch integration, sync my roles
        if (d.userId === currentUser?.id && currentUser?.twitchId) {
          api.syncTwitchRoles(d.guildId).catch(() => {});
        }

        // If I just joined, reload my guild list
        if (d.userId === currentUser?.id) {
          useGuildStore.getState().loadGuilds();
        }

        // Reload members if we're viewing this guild + resolve new member's username
        const activeGuild = useGuildStore.getState().activeGuildId;
        if (activeGuild === d.guildId) {
          api.getMembers(d.guildId, 100).then((members) => {
            useGuildStore.setState((s) => ({
              members: { ...s.members, [d.guildId]: Array.isArray(members) ? members : [] },
            }));
          }).catch(() => {});

          // Resolve username for the new member
          const { usernames } = useGuildStore.getState();
          if (!usernames[d.userId]) {
            api.getProfile(d.userId).then((p) => {
              useGuildStore.setState((s) => ({
                usernames: { ...s.usernames, [d.userId]: p?.displayName || p?.username || "User" },
              }));
            }).catch(() => {});
          }
        }
      });

      nexeWS.on("GUILD_MEMBER_REMOVE", (data) => {
        const d = data as { userId: string; guildId: string };
        const currentUser = useAuthStore.getState().user;
        if (d.userId === currentUser?.id) {
          // Current user was kicked/banned — remove guild from list
          useGuildStore.setState((s) => ({
            guilds: s.guilds.filter((g) => g.id !== d.guildId),
            activeGuildId:
              s.activeGuildId === d.guildId ? null : s.activeGuildId,
            activeChannelId:
              s.activeGuildId === d.guildId ? null : s.activeChannelId,
          }));
        } else {
          // Another member was kicked/banned — remove from member list
          useGuildStore.setState((s) => {
            const guildMembers = s.members[d.guildId];
            if (!guildMembers) return s;
            return {
              members: {
                ...s.members,
                [d.guildId]: guildMembers.filter(
                  (m) => m.userId !== d.userId,
                ),
              },
            };
          });
        }
      });

      nexeWS.on("CHANNEL_UPDATE", (data) => {
        const ch = data as { id: string; guildId: string; name: string; topic: string; slowmodeSeconds: number };
        useGuildStore.setState((s) => {
          const guildChannels = s.channels[ch.guildId];
          if (!guildChannels) return s;
          return {
            channels: {
              ...s.channels,
              [ch.guildId]: guildChannels.map((c) =>
                c.id === ch.id ? { ...c, ...ch } : c,
              ),
            },
          };
        });
      });

      nexeWS.on("GUILD_BAN_REMOVE", (_data) => {
        // Unban event — no immediate UI action needed since the user
        // is not currently a member. Could be used for mod log updates.
      });

      nexeWS.on("GUILD_ROLE_CREATE", (data) => {
        const d = data as { guildId: string; [key: string]: any };
        api.getRoles(d.guildId).then((roles) => {
          useGuildStore.setState((s) => ({
            roles: { ...s.roles, [d.guildId]: Array.isArray(roles) ? roles : [] },
          }));
        }).catch(() => {});
      });

      nexeWS.on("GUILD_ROLE_UPDATE", (data) => {
        const d = data as { guildId: string };
        api.getRoles(d.guildId).then((roles) => {
          useGuildStore.setState((s) => ({
            roles: { ...s.roles, [d.guildId]: Array.isArray(roles) ? roles : [] },
          }));
        }).catch(() => {});
      });

      nexeWS.on("GUILD_ROLE_DELETE", (data) => {
        const d = data as { roleId: string; guildId: string };
        useGuildStore.setState((s) => {
          const guildRoles = s.roles[d.guildId];
          if (!guildRoles) return s;
          return { roles: { ...s.roles, [d.guildId]: guildRoles.filter((r) => r.id !== d.roleId) } };
        });
      });

      nexeWS.on("GUILD_MEMBER_UPDATE", (data) => {
        const d = data as { userId: string; guildId: string; roleIds?: string[] };
        if (d.roleIds) {
          useGuildStore.setState((s) => ({
            memberRoles: { ...s.memberRoles, [d.userId]: d.roleIds! },
          }));
        }
      });

      nexeWS.on("VOICE_STATE_UPDATE", (data) => {
        const state = data as VoiceState;
        useVoiceStore.getState().handleVoiceStateUpdate(state);
      });

      nexeWS.on("NOTIFICATION_CREATE", (data) => {
        const notif = data as AppNotification;
        window.dispatchEvent(new CustomEvent("nexe:notification", { detail: notif }));
      });

      nexeWS.on("PRESENCE_UPDATE", (data) => {
        const d = data as { userId: string; status: string };
        const me = useAuthStore.getState().user;
        // Events carry what others see ("offline" when invisible), so our own
        // status is asked for instead of taken from here.
        if (me && d.userId === me.id) {
          syncOwnStatus();
          return;
        }
        const prevStatus = useGuildStore.getState().presenceMap[d.userId];
        useGuildStore.setState((s) => ({
          presenceMap: { ...s.presenceMap, [d.userId]: d.status },
        }));
        // Friend online notification: notify when a friend goes from offline/undefined to online
        if (d.status === "online" && (!prevStatus || prevStatus === "offline") && me) {
          const rels = useRelationshipStore.getState().relationships;
          const isFriend = rels.some((r) => r.type === "friend" && (r.userId === d.userId || r.targetId === d.userId));
          if (isFriend) {
            const friendName = useGuildStore.getState().usernames[d.userId] || tr("A friend");
            try {
              new Notification(tr("{name} is now online", { name: friendName }), { silent: true });
            } catch { /* permission not granted */ }
          }
        }
      });

      nexeWS.on("STREAM_STATUS_UPDATE", (data) => {
        const d = data as { userId: string; guildId?: string; live: boolean; title?: string; game?: string; viewers?: number; startedAt?: string; thumbnail?: string };
        useGuildStore.setState((s) => {
          const newMap = { ...s.streamStatusMap };
          const newLiveGuilds = new Set(s.liveGuilds);
          if (d.live) {
            newMap[d.userId] = { live: true, title: d.title, game: d.game, viewers: d.viewers, startedAt: d.startedAt, thumbnail: d.thumbnail };
            if (d.guildId) newLiveGuilds.add(d.guildId);

            // Desktop notification for stream going live
            if (Notification.permission === "granted" && localStorage.getItem("nexe:notif:streamLive") === "true") {
              const streamerName = s.usernames[d.userId] || tr("Someone");
              const guildName = s.guilds.find((g) => g.id === d.guildId)?.name || "";
              new Notification(tr("{name} is now live!", { name: streamerName }), {
                body: d.title ? `${d.title}${d.game ? ` — ${d.game}` : ""}` : guildName ? tr("Streaming in {guild}", { guild: guildName }) : tr("Streaming"),
                tag: `stream-live-${d.userId}`,
              });
            }
          } else {
            delete newMap[d.userId];
            // Check if any other user in this guild is still live
            if (d.guildId) {
              const guildMembers = s.members[d.guildId] || [];
              const stillLive = guildMembers.some((m) => m.userId !== d.userId && newMap[m.userId]?.live);
              if (!stillLive) newLiveGuilds.delete(d.guildId);
            }
          }
          return { streamStatusMap: newMap, liveGuilds: newLiveGuilds };
        });
      });

      nexeWS.on("CATEGORY_CREATE", (data) => {
        const cat = data as { id: string; guildId: string; name: string; position: number; createdAt: string };
        useGuildStore.setState((s) => {
          const existing = s.categories[cat.guildId] || [];
          if (existing.some((c) => c.id === cat.id)) return s;
          return {
            categories: { ...s.categories, [cat.guildId]: [...existing, cat] },
          };
        });
      });

      nexeWS.on("CATEGORY_UPDATE", (data) => {
        const cat = data as { id: string; guildId: string; name: string; position: number };
        useGuildStore.setState((s) => {
          const existing = s.categories[cat.guildId];
          if (!existing) return s;
          return {
            categories: {
              ...s.categories,
              [cat.guildId]: existing.map((c) => (c.id === cat.id ? { ...c, ...cat } : c)),
            },
          };
        });
      });

      nexeWS.on("CATEGORY_DELETE", (data) => {
        const d = data as { id: string; guildId: string };
        useGuildStore.setState((s) => {
          const existing = s.categories[d.guildId];
          if (!existing) return s;
          return {
            categories: {
              ...s.categories,
              [d.guildId]: existing.filter((c) => c.id !== d.id),
            },
            // Channels in the deleted category become uncategorized
            channels: {
              ...s.channels,
              [d.guildId]: (s.channels[d.guildId] || []).map((ch) =>
                ch.categoryId === d.id ? { ...ch, categoryId: undefined } : ch
              ),
            },
          };
        });
      });

      // DM events
      nexeWS.on("DM_CHANNEL_CREATE", (data) => {
        useDMStore.getState().handleDMChannelCreate(data as DMChannel);
      });
      nexeWS.on("DM_MESSAGE_CREATE", (data) => {
        const dmMsg = data as DMMessage;
        useDMStore.getState().handleDMMessageCreate(dmMsg);
        // Desktop notification for DMs (when not viewing the channel)
        const dmState = useDMStore.getState();
        if (dmMsg.channelId !== dmState.activeChannelId) {
          const authorName = useGuildStore.getState().usernames[dmMsg.authorId] || tr("Someone");
          try {
            new Notification(`${authorName}`, {
              body: dmMsg.content.length > 100 ? dmMsg.content.slice(0, 100) + "..." : dmMsg.content,
              silent: false,
            });
          } catch { /* notification permission not granted */ }
        }
      });
      nexeWS.on("DM_MESSAGE_UPDATE", (data) => {
        useDMStore.getState().handleDMMessageUpdate(data as DMMessage);
      });
      nexeWS.on("DM_MESSAGE_DELETE", (data) => {
        useDMStore.getState().handleDMMessageDelete(data as { id: string; channelId: string });
      });
      nexeWS.on("DM_TYPING_START", (data) => {
        useDMStore.getState().handleDMTyping(data as { channelId: string; userId: string });
      });
      nexeWS.on("DM_READ", (data) => {
        useDMStore.getState().handleDMRead(data as { channelId: string; userId: string; messageId: string });
      });
      nexeWS.on("DM_REACTION_ADD", (data) => {
        const d = data as { messageId: string; channelId: string; userId: string; emoji: string };
        window.dispatchEvent(new CustomEvent("nexe:dm-reaction", { detail: { ...d, type: "add" } }));
      });
      nexeWS.on("DM_REACTION_REMOVE", (data) => {
        const d = data as { messageId: string; channelId: string; userId: string; emoji: string };
        window.dispatchEvent(new CustomEvent("nexe:dm-reaction", { detail: { ...d, type: "remove" } }));
      });

      // DM Call events
      nexeWS.on("DM_CALL_RING", (data) => {
        useVoiceStore.getState().handleDMCallRing(data as import("../lib/api").DMCallSignal);
      });
      nexeWS.on("DM_CALL_ACCEPT", (data) => {
        useVoiceStore.getState().handleDMCallAccept(data as import("../lib/api").DMCallSignal);
      });
      nexeWS.on("DM_CALL_REJECT", (data) => {
        useVoiceStore.getState().handleDMCallReject(data as import("../lib/api").DMCallSignal);
      });
      nexeWS.on("DM_CALL_END", (data) => {
        useVoiceStore.getState().handleDMCallEnd(data as import("../lib/api").DMCallSignal);
      });

      // Relationship events (friends)
      nexeWS.on("RELATIONSHIP_CREATE", (data) => {
        useRelationshipStore.getState().handleRelationshipCreate(data as Relationship);
      });
      nexeWS.on("RELATIONSHIP_UPDATE", (data) => {
        useRelationshipStore.getState().handleRelationshipUpdate(data as Relationship);
      });
      nexeWS.on("RELATIONSHIP_REMOVE", (data) => {
        useRelationshipStore.getState().handleRelationshipRemove(data as { id: string });
      });

      // Presence heartbeat every 60s
      heartbeatInterval = setInterval(() => {
        api.presenceHeartbeat().then(syncOwnStatus).catch(() => {});
        refreshEveryone();
      }, 60000);

      // On WS reconnect — refresh presence so member list stays accurate
      nexeWS.on("__RECONNECT__", () => {
        refreshEveryone();
      });

      // Auto-idle after 5 minutes of inactivity
      const IDLE_DELAY = 5 * 60 * 1000; // 5 minutes

      const setStatus = (status: string) => {
        api.updatePresence(status).catch(() => {});
        useAuthStore.setState((s) => ({
          user: s.user ? { ...s.user, status: status as "online" | "idle" | "dnd" | "offline" } : null,
        }));
        const uid = useAuthStore.getState().user?.id;
        if (uid) {
          useGuildStore.setState((s) => ({
            presenceMap: { ...s.presenceMap, [uid]: status },
          }));
        }
      };

      resetIdle = () => {
        if (isIdle) {
          isIdle = false;
          setStatus("online");
        }
        if (idleTimeout) clearTimeout(idleTimeout);
        idleTimeout = setTimeout(() => {
          const currentStatus = useAuthStore.getState().user?.status;
          if (currentStatus === "online") {
            isIdle = true;
            setStatus("idle");
          }
        }, IDLE_DELAY);
      };

      window.addEventListener("mousemove", resetIdle);
      window.addEventListener("keydown", resetIdle);
      window.addEventListener("click", resetIdle);
      resetIdle();

    }

    // Clean up voice on page close/refresh
    const handleUnload = () => {
      const voiceState = useVoiceStore.getState();
      if (voiceState.activeCall) {
        // Use sendBeacon for reliability on page unload
        const url = `${API_URL}/voice/leave`;
        const token = localStorage.getItem("token");
        if (token) {
          navigator.sendBeacon(url, "");
          // sendBeacon can't set headers, so also try fetch with keepalive
          fetch(url, {
            method: "POST",
            headers: { "Authorization": "Bearer " + token, "Content-Type": "application/json" },
            keepalive: true,
          }).catch(() => {});
        }
      }
    };
    window.addEventListener("beforeunload", handleUnload);

    return () => {
      window.removeEventListener("beforeunload", handleUnload);
      window.removeEventListener("mousemove", resetIdle);
      window.removeEventListener("keydown", resetIdle);
      window.removeEventListener("click", resetIdle);
      if (idleTimeout) clearTimeout(idleTimeout);
      if (heartbeatInterval) clearInterval(heartbeatInterval);
      nexeWS.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const showWelcome = guilds.length === 0 && !activeGuildId && !loading;
  const activeGuild = guilds.find((g) => g.id === activeGuildId);
  const serverAccent = activeGuild?.accentColor;

  return (
    <div
      className="flex h-screen w-screen overflow-hidden"
      style={serverAccent ? { "--server-accent": serverAccent, "--server-accent-rgb": hexToRgb(serverAccent) } as React.CSSProperties : undefined}
      onContextMenu={(e) => { e.preventDefault(); }}
    >
      <ServerSidebar />

      {showWelcome ? (
        <WelcomeScreen onCreateServer={() => setShowCreateModal(true)} />
      ) : activeGuildId === "__discover__" ? (
        <DiscoveryPage onClose={() => useGuildStore.setState({ activeGuildId: null, activeChannelId: null })} />
      ) : !activeGuildId ? (
        <>
          <DMSidebar />
          {activeDMChannelId === "__requests__" ? <DMRequestsPage /> : activeDMChannelId ? <DMChatOrCall /> : (
            <>
              <FriendsPage />
              <ActiveNowPanel />
            </>
          )}
        </>
      ) : (
        <>
          <div className="flex h-full shrink-0" style={{ width: `${channelWidth / 16}rem` }}>
            <ChannelList />
            <ResizeHandle side="left" onResize={handleChannelResize} />
          </div>
          <VoiceViewOrChat showMembers={showMembers} onToggleMembers={toggleMembers} />
          {showMembers && !isInVoiceView && (
            <div className="flex h-full shrink-0" style={{ width: `${memberWidth / 16}rem` }}>
              <ResizeHandle side="right" onResize={handleMemberResize} />
              <MemberList />
            </div>
          )}
        </>
      )}

      {showCreateModal && (
        <CreateGuildModal onClose={() => setShowCreateModal(false)} />
      )}

      {inviteCode && (
        <JoinServerModal
          initialCode={inviteCode}
          onClose={() => setInviteCode(null)}
        />
      )}

      {/* Floating voice mini-player — persists when navigating away from voice channel */}
      <FloatingVoice />
      <IncomingCall />
      <ScreenSharePicker />

      {globalProfileUserId && (
        <ProfileModal userId={globalProfileUserId} onClose={() => setGlobalProfileUserId(null)} />
      )}
    </div>
  );
}
