//! Presence in Redis. Go reads and writes the same keys while the live
//! connections stay there (F9).

use chrono::{DateTime, SecondsFormat, Utc};
use nexe_domain::presence::{while_connected, Custom, Status};
use redis::{aio::ConnectionManager, AsyncCommands, RedisResult};
use serde::Serialize;
use std::{collections::HashMap, time::Duration};
use uuid::Uuid;

/// Somebody who stops sending heartbeats disappears after this.
const CONNECTED_TTL: i64 = 5 * 60;
const GUILD_TTL: i64 = 10 * 60;

fn user_key(user: Uuid) -> String {
    format!("nexe:presence:{user}")
}
fn chosen_key(user: Uuid) -> String {
    format!("nexe:presence:preferred:{user}")
}
fn guild_key(guild: Uuid) -> String {
    format!("nexe:guild:online:{guild}")
}
fn now() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Presence {
    user_id: Uuid,
    status: &'static str,
    #[serde(skip_serializing_if = "String::is_empty")]
    custom_text: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    custom_emoji: String,
    #[serde(flatten)]
    stream: Option<Stream>,
    #[serde(skip_serializing_if = "Option::is_none")]
    last_seen: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Stream {
    streaming_live: bool,
    #[serde(skip_serializing_if = "String::is_empty")]
    stream_title: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    stream_game: String,
    #[serde(skip_serializing_if = "is_zero")]
    stream_viewers: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    stream_started_at: Option<String>,
    #[serde(skip_serializing_if = "String::is_empty")]
    stream_thumbnail: String,
}

fn is_zero(n: &u32) -> bool {
    *n == 0
}

impl Presence {
    fn is_offline(&self) -> bool {
        self.status == Status::Offline.as_str()
    }

    /// `viewer` sees their own real status; for the rest, an invisible person
    /// cannot be told apart from one who has not connected.
    fn read(user: Uuid, viewer: Uuid, mut f: HashMap<String, String>) -> Self {
        let mut take = |k: &str| f.remove(k).unwrap_or_default();
        let real = Status::parse(&take("status")).unwrap_or(Status::Offline);
        let own = user == viewer;
        if real == Status::Invisible && !own {
            return Self {
                user_id: user,
                status: Status::Offline.as_str(),
                custom_text: String::new(),
                custom_emoji: String::new(),
                stream: None,
                last_seen: None,
            };
        }
        let date = |s: String| DateTime::parse_from_rfc3339(&s).is_ok().then_some(s);
        let live = take("streamingLive") == "true" && real != Status::Offline;
        Self {
            user_id: user,
            status: real.as_str(),
            custom_text: take("customText"),
            custom_emoji: take("customEmoji"),
            stream: live.then(|| Stream {
                streaming_live: true,
                stream_title: take("streamTitle"),
                stream_game: take("streamGame"),
                stream_viewers: take("streamViewers").parse().unwrap_or(0),
                stream_started_at: date(take("streamStartedAt")),
                stream_thumbnail: take("streamThumbnail"),
            }),
            last_seen: date(take("lastSeen")),
        }
    }
}

pub async fn get(
    redis: &mut ConnectionManager,
    viewer: Uuid,
    users: &[Uuid],
) -> RedisResult<Vec<Presence>> {
    if users.is_empty() {
        return Ok(Vec::new());
    }
    let mut pipe = redis::pipe();
    for user in users {
        pipe.hgetall(user_key(*user));
    }
    let found: Vec<HashMap<String, String>> = pipe.query_async(redis).await?;
    Ok(users
        .iter()
        .zip(found)
        .map(|(user, fields)| Presence::read(*user, viewer, fields))
        .collect())
}

/// `remember` is how long a choice such as "do not disturb" survives.
pub async fn set_status(
    redis: &mut ConnectionManager,
    user: Uuid,
    status: Status,
    remember: Duration,
    custom: Option<&Custom>,
) -> RedisResult<()> {
    let mut pipe = redis::pipe();
    pipe.atomic();
    pipe.hset_multiple(
        user_key(user),
        &[("status", status.as_str()), ("lastSeen", &now())],
    )
    .ignore();
    if let Some(custom) = custom {
        write_custom(&mut pipe, user, custom);
    }
    pipe.expire(user_key(user), CONNECTED_TTL).ignore();
    if status.is_remembered() {
        pipe.set_ex(chosen_key(user), status.as_str(), remember.as_secs())
            .ignore();
    } else {
        pipe.del(chosen_key(user)).ignore();
    }
    pipe.query_async(redis).await
}

/// Changes only the text and emoji: status, and how long it lasts, stay.
pub async fn set_custom(
    redis: &mut ConnectionManager,
    user: Uuid,
    custom: &Custom,
) -> RedisResult<()> {
    let mut pipe = redis::pipe();
    pipe.atomic();
    write_custom(&mut pipe, user, custom);
    pipe.expire(user_key(user), CONNECTED_TTL).ignore();
    pipe.query_async(redis).await
}

fn write_custom(pipe: &mut redis::Pipeline, user: Uuid, custom: &Custom) {
    pipe.hset_multiple(
        user_key(user),
        &[
            ("customText", custom.text()),
            ("customEmoji", custom.emoji()),
        ],
    )
    .ignore();
}

/// Keeps the person connected in their servers. Returns the new status when
/// the others would notice a change.
pub async fn heartbeat(
    redis: &mut ConnectionManager,
    user: Uuid,
    guilds: &[Uuid],
) -> RedisResult<Option<Status>> {
    let (stored, chosen): (Option<String>, Option<String>) = redis::pipe()
        .hget(user_key(user), "status")
        .get(chosen_key(user))
        .query_async(redis)
        .await?;
    let stored = stored.as_deref().and_then(Status::parse);
    let status = while_connected(stored, chosen.as_deref().and_then(Status::parse));

    let mut pipe = redis::pipe();
    pipe.atomic();
    if stored != Some(status) {
        pipe.hset(user_key(user), "status", status.as_str())
            .ignore();
    }
    pipe.hset(user_key(user), "lastSeen", now()).ignore();
    pipe.expire(user_key(user), CONNECTED_TTL).ignore();
    for guild in guilds {
        pipe.sadd(guild_key(*guild), user.to_string()).ignore();
        pipe.expire(guild_key(*guild), GUILD_TTL).ignore();
    }
    pipe.query_async::<()>(redis).await?;

    let before = stored.unwrap_or(Status::Offline).seen_by_others();
    let after = status.seen_by_others();
    Ok((before != after).then_some(after))
}

/// People connected in the server, leaving out who chose to be invisible.
pub async fn online_in(
    redis: &mut ConnectionManager,
    viewer: Uuid,
    guild: Uuid,
) -> RedisResult<Vec<Presence>> {
    let users = tracked(redis, guild).await?;
    let mut people = get(redis, viewer, &users).await?;
    people.retain(|p| !p.is_offline());
    Ok(people)
}

/// Which of those servers have somebody streaming right now.
pub async fn live_guilds(
    redis: &mut ConnectionManager,
    viewer: Uuid,
    guilds: &[Uuid],
) -> RedisResult<Vec<Uuid>> {
    let mut live = Vec::new();
    for guild in guilds {
        let users = tracked(redis, *guild).await?;
        let people = get(redis, viewer, &users).await?;
        if people.iter().any(|p| p.stream.is_some()) {
            live.push(*guild);
        }
    }
    Ok(live)
}

async fn tracked(redis: &mut ConnectionManager, guild: Uuid) -> RedisResult<Vec<Uuid>> {
    let ids: Vec<String> = redis.smembers(guild_key(guild)).await?;
    Ok(ids.iter().filter_map(|id| id.parse().ok()).collect())
}
