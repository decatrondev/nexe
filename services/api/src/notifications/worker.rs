//! Turns new messages into notifications. Only one process may do this, or
//! people would get everything twice: see `NEXE_NOTIFICATIONS_WORKER`.

use super::{push::Push, store};
use futures_util::StreamExt;
use nexe_domain::notifications::{kind_for, preview, Mentions};
use redis::aio::ConnectionManager;
use serde::Deserialize;
use sqlx::PgPool;
use std::{sync::Arc, time::Duration};
use uuid::Uuid;

const RETRY: Duration = Duration::from_secs(2);

#[derive(Clone)]
pub struct Worker {
    pub db: PgPool,
    pub redis: ConnectionManager,
    pub push: Option<Arc<Push>>,
}

impl Worker {
    /// Listens for ever, connecting again whenever Redis goes away.
    pub async fn run(self, client: redis::Client) {
        loop {
            match self.listen(&client).await {
                Ok(()) => tracing::warn!("notifications: Redis closed the connection"),
                Err(e) => tracing::error!("notifications: Redis: {e}"),
            }
            tokio::time::sleep(RETRY).await;
        }
    }

    async fn listen(&self, client: &redis::Client) -> redis::RedisResult<()> {
        let mut events = client.get_async_pubsub().await?;
        events.psubscribe("nexe:events:guild:*").await?;
        tracing::info!("notifications: listening for messages");
        let mut events = events.into_on_message();
        while let Some(event) = events.next().await {
            self.handle(event.get_payload_bytes()).await;
        }
        Ok(())
    }

    pub async fn handle(&self, event: &[u8]) {
        let Some((message, content)) = parse(event) else {
            return;
        };
        if let Err(e) = self.notify(&message, &content).await {
            tracing::error!(message = %message.id, "notifications not created: {e:#}");
        }
    }

    async fn notify(&self, message: &store::Message, content: &str) -> anyhow::Result<()> {
        let mentions = Mentions::parse(content);
        let people: Vec<_> = store::audience(&self.db, message, &mentions)
            .await?
            .into_iter()
            .filter_map(|(user, reach, level)| Some((user, kind_for(reach, level)?)))
            .collect();
        if people.is_empty() {
            return Ok(());
        }
        let list = store::create(&self.db, message, &preview(content), &people).await?;
        // Already saved: they will see it in the bell even if this fails.
        if let Err(e) = nexe_events::notify(&mut self.redis.clone(), &list).await {
            tracing::warn!("notification events not sent: {e}");
        }
        if let Some(push) = self.push.clone() {
            let db = self.db.clone();
            tokio::spawn(async move {
                if let Err(e) = push.deliver(&db, &list).await {
                    tracing::warn!("push not sent: {e:#}");
                }
            });
        }
        Ok(())
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Envelope {
    #[serde(rename = "type")]
    kind: String,
    guild_id: String,
    #[serde(default)]
    channel_id: String,
    data: serde_json::Value,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Created {
    id: Uuid,
    author_id: String,
    content: String,
    reply_to_id: Option<Uuid>,
}

/// Messages of the server itself and of the Twitch bridge have no author here
/// and never notify anybody.
fn parse(event: &[u8]) -> Option<(store::Message, String)> {
    let e: Envelope = serde_json::from_slice(event).ok()?;
    if e.kind != "MESSAGE_CREATE" {
        return None;
    }
    let read = || -> anyhow::Result<_> {
        Ok((
            e.guild_id.parse::<Uuid>()?,
            e.channel_id.parse::<Uuid>()?,
            Created::deserialize(&e.data)?,
        ))
    };
    let (guild, channel, data) = read()
        .map_err(|e| tracing::warn!("message event not understood: {e}"))
        .ok()?;
    let author = data.author_id.parse().ok()?;
    let message = store::Message {
        id: data.id,
        guild,
        channel,
        author,
        reply_to: data.reply_to_id,
    };
    Some((message, data.content))
}
