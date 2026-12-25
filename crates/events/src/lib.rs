//! Live events. The process that holds the WebSocket connections listens to
//! these Redis channels and delivers them to whoever is connected.

use chrono::{DateTime, Utc};
use redis::{aio::ConnectionManager, RedisResult};
use serde::Serialize;
use serde_json::json;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", content = "data", rename_all_fields = "camelCase")]
pub enum Event {
    /// `status` is what the others see, never "invisible".
    #[serde(rename = "PRESENCE_UPDATE")]
    Presence { user_id: Uuid, status: &'static str },
    #[serde(rename = "NOTIFICATION_CREATE")]
    Notification(Notification),
}

/// One entry of somebody's inbox.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Notification {
    pub id: Uuid,
    pub user_id: Uuid,
    #[serde(rename = "type")]
    pub kind: String,
    pub guild_id: Uuid,
    pub channel_id: Uuid,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message_id: Option<Uuid>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub author_id: Option<Uuid>,
    pub content: String,
    pub read: bool,
    pub created_at: DateTime<Utc>,
}

/// Sends each notification to its owner, on every device they have open.
pub async fn notify(redis: &mut ConnectionManager, list: &[Notification]) -> RedisResult<()> {
    if list.is_empty() {
        return Ok(());
    }
    let mut pipe = redis::pipe();
    for n in list {
        let mut event = json!(Event::Notification(n.clone()));
        event["userId"] = json!(n.user_id);
        pipe.publish(
            format!("nexe:notifications:user:{}", n.user_id),
            event.to_string(),
        )
        .ignore();
    }
    pipe.query_async(redis).await
}

/// Sends the event to everybody connected in those servers.
pub async fn to_guilds(
    redis: &mut ConnectionManager,
    guilds: &[Uuid],
    event: &Event,
) -> RedisResult<()> {
    if guilds.is_empty() {
        return Ok(());
    }
    let mut pipe = redis::pipe();
    for guild in guilds {
        pipe.publish(
            format!("nexe:events:guild:{guild}"),
            envelope(*guild, event),
        )
        .ignore();
    }
    pipe.query_async(redis).await
}

fn envelope(guild: Uuid, event: &Event) -> String {
    let mut v = json!(event);
    v["guildId"] = json!(guild);
    v.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn has_the_shape_go_expects() {
        let id = Uuid::nil();
        let e = Event::Presence {
            user_id: id,
            status: "dnd",
        };
        assert_eq!(
            envelope(id, &e),
            format!(
                r#"{{"type":"PRESENCE_UPDATE","data":{{"userId":"{id}","status":"dnd"}},"guildId":"{id}"}}"#
            )
        );
    }
}
