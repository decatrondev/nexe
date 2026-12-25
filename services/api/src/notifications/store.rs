use super::{digest::Pending, push::Subscription};
use nexe_domain::notifications::{effective, Kind, Level, Mentions, Reach};
use nexe_events::Notification;
use sqlx::{postgres::PgRow, PgPool, Result, Row};
use uuid::Uuid;

const INBOX: i64 = 50;
const COLUMNS: &str =
    "id, user_id, type, guild_id, channel_id, message_id, author_id, content, read, created_at";

fn notification(r: PgRow) -> Result<Notification> {
    Ok(Notification {
        id: r.try_get("id")?,
        user_id: r.try_get("user_id")?,
        kind: r.try_get("type")?,
        guild_id: r.try_get("guild_id")?,
        channel_id: r.try_get("channel_id")?,
        message_id: r.try_get("message_id")?,
        author_id: r.try_get("author_id")?,
        content: r.try_get("content")?,
        read: r.try_get("read")?,
        created_at: r.try_get("created_at")?,
    })
}

pub async fn inbox(db: &PgPool, user: Uuid, only_unread: bool) -> Result<Vec<Notification>> {
    sqlx::query(&format!(
        "SELECT {COLUMNS} FROM notifications WHERE user_id = $1 AND NOT (read AND $2)
         ORDER BY created_at DESC LIMIT $3"
    ))
    .bind(user)
    .bind(only_unread)
    .bind(INBOX)
    .try_map(notification)
    .fetch_all(db)
    .await
}

pub async fn unread(db: &PgPool, user: Uuid) -> Result<i64> {
    sqlx::query_scalar("SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND read = false")
        .bind(user)
        .fetch_one(db)
        .await
}

pub async fn mark_read(db: &PgPool, user: Uuid, id: Uuid) -> Result<bool> {
    let done = sqlx::query("UPDATE notifications SET read = true WHERE id = $1 AND user_id = $2")
        .bind(id)
        .bind(user)
        .execute(db)
        .await?;
    Ok(done.rows_affected() > 0)
}

pub async fn mark_all_read(db: &PgPool, user: Uuid) -> Result<()> {
    sqlx::query("UPDATE notifications SET read = true WHERE user_id = $1 AND read = false")
        .bind(user)
        .execute(db)
        .await
        .map(drop)
}

pub async fn delete(db: &PgPool, user: Uuid, id: Uuid) -> Result<()> {
    sqlx::query("DELETE FROM notifications WHERE id = $1 AND user_id = $2")
        .bind(id)
        .bind(user)
        .execute(db)
        .await
        .map(drop)
}

/// Whether they belong to the server, and whether the channel is part of it.
pub async fn place(
    db: &PgPool,
    user: Uuid,
    guild: Uuid,
    channel: Option<Uuid>,
) -> Result<(bool, bool)> {
    sqlx::query_as(
        "SELECT EXISTS(SELECT 1 FROM guild_members WHERE guild_id = $1 AND user_id = $2),
                $3::uuid IS NULL OR EXISTS(SELECT 1 FROM channels WHERE id = $3 AND guild_id = $1)",
    )
    .bind(guild)
    .bind(user)
    .bind(channel)
    .fetch_one(db)
    .await
}

fn parse(level: Option<String>) -> Option<Level> {
    level.as_deref().and_then(Level::parse)
}

pub async fn level(db: &PgPool, user: Uuid, guild: Uuid, channel: Option<Uuid>) -> Result<Level> {
    let (own, general): (Option<String>, Option<String>) = sqlx::query_as(
        "SELECT MAX(level) FILTER (WHERE channel_id = $3), MAX(level) FILTER (WHERE channel_id IS NULL)
         FROM notification_preferences WHERE user_id = $1 AND guild_id = $2",
    )
    .bind(user)
    .bind(guild)
    .bind(channel)
    .fetch_one(db)
    .await?;
    Ok(effective(parse(own), parse(general)))
}

pub async fn set_level(
    db: &PgPool,
    user: Uuid,
    guild: Uuid,
    channel: Option<Uuid>,
    level: Level,
) -> Result<()> {
    let conflict = match channel {
        Some(_) => "(user_id, guild_id, channel_id)",
        None => "(user_id, guild_id) WHERE channel_id IS NULL",
    };
    sqlx::query(&format!(
        "INSERT INTO notification_preferences (user_id, guild_id, channel_id, level)
         VALUES ($1, $2, $3, $4) ON CONFLICT {conflict} DO UPDATE SET level = $4"
    ))
    .bind(user)
    .bind(guild)
    .bind(channel)
    .bind(level.as_str())
    .execute(db)
    .await
    .map(drop)
}

pub struct Message {
    pub id: Uuid,
    pub guild: Uuid,
    pub channel: Uuid,
    pub author: Uuid,
    pub reply_to: Option<Uuid>,
}

/// Members the message may concern, with what they chose to hear about.
pub async fn audience(
    db: &PgPool,
    m: &Message,
    mentions: &Mentions,
) -> Result<Vec<(Uuid, Reach, Level)>> {
    sqlx::query(
        "SELECT * FROM (
           SELECT gm.user_id, c.level AS own, g.level AS general,
             gm.user_id = ANY($4) AS mentioned,
             EXISTS(SELECT 1 FROM member_roles mr JOIN roles r ON r.id = mr.role_id
                    WHERE mr.member_id = gm.id AND r.guild_id = $1 AND r.id = ANY($5)) AS role,
             COALESCE(gm.user_id = (SELECT author_id FROM messages WHERE id = $6 AND channel_id = $2), false) AS replied
           FROM guild_members gm
           LEFT JOIN notification_preferences c
             ON c.user_id = gm.user_id AND c.guild_id = $1 AND c.channel_id = $2
           LEFT JOIN notification_preferences g
             ON g.user_id = gm.user_id AND g.guild_id = $1 AND g.channel_id IS NULL
           WHERE gm.guild_id = $1 AND gm.user_id <> $3
         ) p
         WHERE $7 OR mentioned OR role OR replied OR COALESCE(own, general) = 'all'",
    )
    .bind(m.guild)
    .bind(m.channel)
    .bind(m.author)
    .bind(&mentions.users)
    .bind(&mentions.roles)
    .bind(m.reply_to)
    .bind(mentions.everyone)
    .try_map(|r: PgRow| {
        let reach = Reach {
            mentioned: r.try_get("mentioned")?,
            everyone: mentions.everyone,
            role: r.try_get("role")?,
            replied: r.try_get("replied")?,
        };
        let level = effective(parse(r.try_get("own")?), parse(r.try_get("general")?));
        Ok((r.try_get("user_id")?, reach, level))
    })
    .fetch_all(db)
    .await
}

pub async fn create(
    db: &PgPool,
    m: &Message,
    content: &str,
    people: &[(Uuid, Kind)],
) -> Result<Vec<Notification>> {
    let (users, kinds): (Vec<Uuid>, Vec<&str>) =
        people.iter().map(|(u, k)| (*u, k.as_str())).unzip();
    sqlx::query(&format!(
        "INSERT INTO notifications (id, user_id, type, guild_id, channel_id, message_id, author_id, content)
         SELECT gen_random_uuid(), p.user_id, p.type, $3, $4, $5, $6, $7
         FROM UNNEST($1::uuid[], $2::text[]) AS p(user_id, type)
         RETURNING {COLUMNS}"
    ))
    .bind(users)
    .bind(kinds)
    .bind(m.guild)
    .bind(m.channel)
    .bind(m.id)
    .bind(m.author)
    .bind(content)
    .try_map(notification)
    .fetch_all(db)
    .await
}

/// People with at least three unread ones from the last day.
pub async fn with_pending(db: &PgPool) -> Result<Vec<Pending>> {
    sqlx::query_as(
        "SELECT u.id AS user_id, u.email, u.username, COUNT(*) AS unread
         FROM notifications n JOIN users u ON u.id = n.user_id
         WHERE n.read = false AND n.created_at > NOW() - INTERVAL '1 day'
           AND u.email_verified AND NOT u.disabled
         GROUP BY u.id HAVING COUNT(*) >= 3
         ORDER BY unread DESC LIMIT 500",
    )
    .fetch_all(db)
    .await
}

/// A browser belongs to whoever signed in last.
pub async fn subscribe(db: &PgPool, user: Uuid, s: &Subscription) -> Result<()> {
    sqlx::query(
        "INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4)
         ON CONFLICT (endpoint) DO UPDATE SET user_id = $1, p256dh = $3, auth = $4",
    )
    .bind(user)
    .bind(&s.endpoint)
    .bind(&s.p256dh)
    .bind(&s.auth)
    .execute(db)
    .await
    .map(drop)
}

pub async fn unsubscribe(db: &PgPool, user: Uuid, endpoint: &str) -> Result<()> {
    sqlx::query("DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2")
        .bind(user)
        .bind(endpoint)
        .execute(db)
        .await
        .map(drop)
}

pub async fn forget(db: &PgPool, endpoint: &str) -> Result<()> {
    sqlx::query("DELETE FROM push_subscriptions WHERE endpoint = $1")
        .bind(endpoint)
        .execute(db)
        .await
        .map(drop)
}

pub async fn subscriptions(db: &PgPool, users: &[Uuid]) -> Result<Vec<(Uuid, Subscription)>> {
    sqlx::query(
        "SELECT user_id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ANY($1)",
    )
    .bind(users)
    .try_map(|r: PgRow| {
        Ok((
            r.try_get("user_id")?,
            Subscription {
                endpoint: r.try_get("endpoint")?,
                p256dh: r.try_get("p256dh")?,
                auth: r.try_get("auth")?,
            },
        ))
    })
    .fetch_all(db)
    .await
}
