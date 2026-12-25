// Recorrido que hace la app. Cada paso queda grabado con su respuesta.
// `v` guarda los ids que devuelve el servidor para usarlos en los pasos siguientes.

const soon = () => new Date(Date.now() + 86_400_000).toISOString();
const NOBODY = "00000000-0000-4000-8000-000000000000";

export default async function scenario({ ana, beto, caro, visitor, v, live }) {
  // --- Cuenta ---
  await visitor.get("/tiers");
  await visitor.get("/guilds/me");
  await visitor.post("/auth/login", { email: ana.email, password: "otra-clave" });
  await visitor.post("/auth/refresh", { refreshToken: "nope" });
  await visitor.post("/auth/register", { username: "a", email: "x", password: "1" });
  await ana.get("/users/@me");
  await ana.get("/auth/sessions");
  await ana.get(`/users/${ana.id}/profile`);
  await ana.patch("/users/@me/profile", {
    displayName: "Ana", bio: "Hola", accentColor: "#112233",
    socialLinks: [{ platform: "GitHub", url: "https://github.com/ana" }],
  });
  await beto.get(`/users/${ana.id}/profile`);
  await ana.get(`/users/${ana.id}/badges`);
  await ana.get(`/users/${ana.id}/activity?limit=20`);
  await ana.get("/users/@me/account/status");

  // --- Servidor, canales y roles ---
  v.guild = (await ana.post("/guilds", { name: "Casa", description: "Prueba", isStreamerServer: false })).id;
  await ana.post("/guilds", { name: "", description: "", isStreamerServer: false });
  await ana.get("/guilds/me");
  await ana.get(`/guilds/${v.guild}`);
  await ana.get(`/guilds/${NOBODY}`);
  await ana.patch(`/guilds/${v.guild}`, { description: "Otra", accentColor: "#445566" });
  await beto.patch(`/guilds/${v.guild}`, { name: "Robado" });
  v.category = (await ana.post(`/guilds/${v.guild}/categories`, { name: "Charla" })).id;
  await ana.get(`/guilds/${v.guild}/categories`);
  await ana.patch(`/categories/${v.category}`, { name: "Charlas" });
  v.channel = (await ana.post(`/guilds/${v.guild}/channels`, { name: "sala", type: "text", categoryId: v.category })).id;
  v.voice = (await ana.post(`/guilds/${v.guild}/channels`, { name: "voz", type: "voice" })).id;
  await ana.get(`/guilds/${v.guild}/channels`);
  await ana.patch(`/channels/${v.channel}`, { topic: "Tema", slowmodeSeconds: 0 });
  v.role = (await ana.post(`/guilds/${v.guild}/roles`, { name: "Mod", color: "#ff0000", permissions: 0 })).id;
  await ana.patch(`/roles/${v.role}`, { guildId: v.guild, name: "Moderador", hoisted: true });
  await ana.get(`/guilds/${v.guild}/roles`);

  // --- Entrar ---
  v.invite = (await ana.post(`/guilds/${v.guild}/invites`, { channelId: v.channel, maxUses: 5 })).code;
  await ana.get(`/guilds/${v.guild}/invites`);
  await beto.post(`/invites/${v.invite}/use`);
  await beto.post("/invites/noexiste/use");
  await caro.post(`/invites/${v.invite}/use`);
  await ana.get(`/guilds/${v.guild}/members?limit=50`);
  await ana.put(`/guilds/${v.guild}/members/${beto.id}/roles/${v.role}`);
  await ana.del(`/guilds/${v.guild}/members/${beto.id}/roles/${v.role}`);

  // Desde aquí Ana y Beto están conectados en vivo.
  await live(ana, beto);

  // --- Presencia ---
  await ana.patch("/users/@me/presence", { status: "dnd" });
  await ana.patch("/users/@me/presence", { status: "bailando" });
  await ana.patch("/users/@me/status", { customText: "Probando", customEmoji: "🎧" });
  await ana.post("/users/@me/heartbeat");
  await beto.get(`/users/${ana.id}/presence`);
  await beto.post("/users/bulk-presence", { userIds: [ana.id, NOBODY] });
  await beto.get(`/guilds/${v.guild}/online`);
  await beto.post("/guilds/live", { guildIds: [v.guild] });

  // --- Mensajes ---
  v.msg = (await ana.post(`/channels/${v.channel}/messages`, { content: "Hola mundo" })).id;
  v.reply = (await beto.post(`/channels/${v.channel}/messages`, { content: "Buenas", replyToId: v.msg })).id;
  await beto.post(`/channels/${v.channel}/messages`, { content: "" });
  await beto.post(`/channels/${v.channel}/messages`, { content: "a".repeat(20_000) });
  await visitor.post(`/channels/${v.channel}/messages`, { content: "colado" });
  await beto.get(`/channels/${v.channel}/messages?limit=50`);
  await beto.get(`/channels/${NOBODY}/messages`);
  await ana.patch(`/messages/${v.msg}`, { content: "Hola a todos" });
  await beto.patch(`/messages/${v.msg}`, { content: "ajeno" });
  await ana.get(`/messages/${v.msg}/edits`);
  await beto.put(`/messages/${v.msg}/reactions/${encodeURIComponent("👍")}/@me`);
  await ana.get(`/messages/${v.msg}/reactions`);
  await beto.del(`/messages/${v.msg}/reactions/${encodeURIComponent("👍")}/@me`);
  await ana.put(`/messages/${v.msg}/pin`);
  await beto.put(`/messages/${v.reply}/pin`);
  await ana.get(`/channels/${v.channel}/pins`);
  await ana.del(`/messages/${v.msg}/pin`);
  await beto.post(`/messages/${v.msg}/thread`, { content: "En el hilo" });
  await ana.get(`/messages/${v.msg}/thread`);
  await ana.get(`/channels/${v.channel}/search?q=todos&limit=10`);
  await beto.get("/users/@me/unread");
  await beto.post(`/channels/${v.channel}/ack`, {});
  v.poll = (await ana.post(`/channels/${v.channel}/polls`, { question: "¿Sí?", options: ["Sí", "No"] })).id;
  await beto.del(`/messages/${v.reply}`);
  await beto.del(`/messages/${v.msg}`);

  // --- Permisos y moderación ---
  await ana.get(`/channels/${v.channel}/overrides`);
  await ana.put(`/channels/${v.channel}/overrides`, { targetId: v.role, targetType: "role", allow: 0, deny: 0 });
  await beto.put(`/channels/${v.channel}/overrides`, { targetId: v.role, targetType: "role", allow: 0, deny: 0 });
  v.rule = (await ana.post(`/guilds/${v.guild}/automod`, {
    type: "blocked_words", config: { words: ["feo"] }, action: "block", enabled: true,
  }))?.id;
  await ana.get(`/guilds/${v.guild}/automod`);
  await beto.post(`/channels/${v.channel}/messages`, { content: "qué feo" });
  await ana.post(`/guilds/${v.guild}/members/${caro.id}/warn`, { reason: "Aviso" });
  await ana.post(`/guilds/${v.guild}/members/${caro.id}/timeout`, { duration: 60, reason: "Calma" });
  await caro.post(`/channels/${v.channel}/messages`, { content: "silenciada" });
  await beto.post(`/guilds/${v.guild}/bans`, { targetId: caro.id, reason: "x" });
  await ana.post(`/guilds/${v.guild}/bans`, { targetId: caro.id, reason: "Fuera" });
  await ana.get(`/guilds/${v.guild}/bans`);
  await caro.post(`/invites/${v.invite}/use`);
  await ana.del(`/guilds/${v.guild}/bans/${caro.id}`);
  await ana.get(`/guilds/${v.guild}/audit-log`);

  // --- Comunidad ---
  await visitor.get("/discover/categories");
  await visitor.get("/discover/tags");
  await visitor.get("/discover/vanity/no-existe");
  v.event = (await ana.post(`/guilds/${v.guild}/events`, { name: "Noche de juegos", description: "", startTime: soon() }))?.id;
  await ana.get(`/guilds/${v.guild}/events`);
  await ana.post(`/guilds/${v.guild}/webhooks`, { channelId: v.channel, name: "Gancho" });
  await ana.get(`/guilds/${v.guild}/webhooks`);
  v.pack = (await ana.post(`/guilds/${v.guild}/sticker-packs`, { name: "Pack", description: "" }))?.id;
  await ana.get(`/guilds/${v.guild}/sticker-packs`);
  await ana.get(`/guilds/${v.guild}/stickers`);

  // --- Amigos y mensajes directos ---
  v.friend = (await ana.post("/relationships", { targetUsername: beto.username, type: "pending" })).id;
  await beto.get("/relationships");
  await beto.patch(`/relationships/${v.friend}`, { action: "accept" });
  await ana.get("/relationships?type=friend");
  await ana.get(`/relationships/mutual/${beto.id}`);
  await ana.get("/privacy");
  await ana.put("/privacy", { whoCanDm: "friends" });
  v.dm = (await ana.post("/dm-channels", { targetId: beto.id })).id;
  await ana.get("/dm-channels");
  v.dmMsg = (await ana.post(`/dm-channels/${v.dm}/messages`, { content: "Oye" })).id;
  await caro.get(`/dm-channels/${v.dm}/messages`);
  await beto.get("/dm-unreads");
  await beto.post(`/dm-channels/${v.dm}/ack`, { messageId: v.dmMsg });
  await beto.post(`/dm-channels/${v.dm}/typing`);
  await beto.put(`/dm-messages/${v.dmMsg}/reactions/${encodeURIComponent("❤️")}/@me`);
  await ana.get(`/dm-messages/${v.dmMsg}/reactions`);
  await ana.patch(`/dm-messages/${v.dmMsg}`, { content: "Oye tú" });
  await ana.get(`/dm-channels/${v.dm}/messages?limit=50`);
  await ana.get(`/dm-channels/${v.dm}/search?q=Oye&limit=25`);
  await ana.post(`/dm-channels/${v.dm}/scheduled`, { content: "Luego", sendAt: soon() });
  await ana.get(`/dm-channels/${v.dm}/scheduled`);
  await ana.post("/dm-reminders", { channelId: v.dm, messageId: v.dmMsg, remindAt: soon() });
  await ana.get("/dm-reminders");
  v.list = (await ana.post("/friend-categories", { name: "Cercanos", color: "#abcdef" })).id;
  await ana.put(`/friend-categories/${v.list}/members/${beto.id}`);
  await ana.get("/friend-categories");
  await ana.get("/dm-requests");
  await ana.del(`/dm-messages/${v.dmMsg}`);

  // --- Notificaciones ---
  await beto.get("/notifications/unread-count");
  await beto.get(`/notifications/preferences/${v.guild}`);
  await beto.put(`/notifications/preferences/${v.guild}`, { level: "mentions" });
  // Un nivel inválido no se compara: Go lo cambiaba por «mentions» sin avisar y Rust lo rechaza.
  await ana.post(`/channels/${v.channel}/messages`, { content: `<@${beto.id}> mira esto @everyone` });
  await new Promise((r) => setTimeout(r, 500)); // el aviso se crea aparte
  const [notice] = await beto.get("/notifications?unread=true");
  await beto.post(`/notifications/${notice.id}/read`);
  await beto.get("/notifications");
  await beto.del(`/notifications/${notice.id}`);
  await beto.post("/notifications/read-all");
  await beto.get("/notifications?unread=true");

  // --- Voz (sin LiveKit real) ---
  await ana.post("/voice/join", { guildId: v.guild, channelId: v.voice });
  await ana.get("/voice/state/@me");
  await ana.patch("/voice/state", { selfMute: true, selfDeaf: false });
  await beto.get(`/voice/guild/${v.guild}/states`);
  await ana.post("/voice/leave");

  // --- Salir ---
  await beto.del(`/guilds/${v.guild}/members/@me`);
  await beto.del(`/guilds/${v.guild}`);
  await ana.del(`/guilds/${v.guild}`);
  await visitor.post("/internal/xp", { userId: ana.id, xp: 10, reason: "x" });
  await visitor.get("/no-existe");
  await caro.post("/auth/logout");
  await caro.get("/users/@me");
}
