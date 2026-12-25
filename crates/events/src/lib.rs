//! Live events. The process that holds the WebSocket connections listens to
//! these Redis channels and delivers them to whoever is connected.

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
