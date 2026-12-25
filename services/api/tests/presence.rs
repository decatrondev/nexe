//! Presence, against a real Redis and the test database.

#![allow(clippy::unwrap_used, clippy::panic)]

mod common;

use axum::{http::StatusCode, Router};
use common::{api, req, send, token_for, var};
use futures_util::StreamExt;
use redis::AsyncCommands;
use serde_json::{json, Value};
use std::time::Duration;
use uuid::Uuid;

struct World {
    app: Router,
    db: sqlx::PgPool,
    redis: redis::aio::ConnectionManager,
    guild: Uuid,
    ana: Uuid,
    beto: Uuid,
    stranger: Uuid,
}

/// Ana and Beto share a server; the stranger does not.
async fn world() -> World {
    let db = sqlx::PgPool::connect(&var("NEXE_TEST_DB_URL"))
        .await
        .unwrap();
    let [guild, ana, beto, stranger] = std::array::from_fn(|_| Uuid::new_v4());
    sqlx::query("INSERT INTO guilds (id, name, owner_id) VALUES ($1, 'Prueba', $2)")
        .bind(guild)
        .bind(ana)
        .execute(&db)
        .await
        .unwrap();
    sqlx::query("INSERT INTO guild_members (guild_id, user_id) VALUES ($1, $2), ($1, $3)")
        .bind(guild)
        .bind(ana)
        .bind(beto)
        .execute(&db)
        .await
        .unwrap();
    World {
        app: api("http://127.0.0.1:1").await,
        db,
        redis: common::guard().await.redis.clone(),
        guild,
        ana,
        beto,
        stranger,
    }
}

impl World {
    async fn call(&self, who: Uuid, method: &str, path: &str, body: Value) -> (StatusCode, Value) {
        let auth = format!("Bearer {}", token_for(who, "free", Uuid::new_v4()));
        let headers = [
            ("authorization", auth.as_str()),
            ("content-type", "application/json"),
        ];
        let (status, _, body) =
            send(&self.app, req(method, path, &headers, &body.to_string())).await;
        (status, body)
    }

    async fn ok(&self, who: Uuid, method: &str, path: &str, body: Value) {
        let (status, answer) = self.call(who, method, path, body).await;
        assert_eq!(status, StatusCode::NO_CONTENT, "{path}: {answer}");
    }

    async fn sees(&self, viewer: Uuid, who: Uuid) -> Value {
        let (status, body) = self
            .call(viewer, "GET", &format!("/users/{who}/presence"), json!({}))
            .await;
        assert_eq!(status, StatusCode::OK);
        body
    }

    async fn online(&self, viewer: Uuid) -> Vec<Value> {
        let path = format!("/guilds/{}/online", self.guild);
        let (status, body) = self.call(viewer, "GET", &path, json!({})).await;
        assert_eq!(status, StatusCode::OK);
        body.as_array().unwrap().clone()
    }

    async fn clean(mut self) {
        sqlx::query("DELETE FROM guilds WHERE id = $1")
            .bind(self.guild)
            .execute(&self.db)
            .await
            .unwrap();
        let _: () = self
            .redis
            .del(format!("nexe:guild:online:{}", self.guild))
            .await
            .unwrap();
    }
}

#[tokio::test]
async fn a_temporary_status_ends_by_itself() {
    let mut w = world().await;
    let set = json!({ "status": "dnd", "clearAfter": 60 });
    w.ok(w.ana, "PATCH", "/users/@me/presence", set).await;
    w.ok(w.ana, "POST", "/users/@me/heartbeat", json!({})).await;
    assert_eq!(w.sees(w.beto, w.ana).await["status"], "dnd");
    let key = format!("nexe:presence:preferred:{}", w.ana);
    let left: i64 = w.redis.ttl(&key).await.unwrap();
    assert!((3590..=3600).contains(&left), "{left}");

    // Changing the text must not make it last longer.
    let text = json!({ "customText": "Grabando", "customEmoji": "🎬" });
    w.ok(w.ana, "PATCH", "/users/@me/status", text).await;
    let left: i64 = w.redis.ttl(&key).await.unwrap();
    assert!(left <= 3600, "{left}");

    // The hour goes by.
    let _: () = w.redis.del(&key).await.unwrap();
    w.ok(w.ana, "POST", "/users/@me/heartbeat", json!({})).await;
    let seen = w.sees(w.beto, w.ana).await;
    assert_eq!(
        (&seen["status"], &seen["customText"]),
        (&json!("online"), &json!("Grabando"))
    );
    w.clean().await;
}

#[tokio::test]
async fn invisible_gives_nothing_away() {
    let w = world().await;
    let text = json!({ "customText": "Aquí", "customEmoji": "" });
    w.ok(w.ana, "PATCH", "/users/@me/status", text.clone())
        .await;
    w.ok(w.beto, "POST", "/users/@me/heartbeat", json!({}))
        .await;
    assert_eq!(w.online(w.beto).await.len(), 2);

    w.ok(
        w.ana,
        "PATCH",
        "/users/@me/presence",
        json!({ "status": "invisible" }),
    )
    .await;
    let nobody = json!({ "userId": w.ana, "status": "offline" });
    assert_eq!(w.sees(w.beto, w.ana).await, nobody);
    // Go showed the person as online after this.
    w.ok(w.ana, "PATCH", "/users/@me/status", text).await;
    w.ok(w.ana, "POST", "/users/@me/heartbeat", json!({})).await;
    assert_eq!(w.sees(w.beto, w.ana).await, nobody);
    let online = w.online(w.beto).await;
    assert_eq!(online.len(), 1);
    assert_eq!(online[0]["userId"], json!(w.beto));

    // But they do see their own.
    assert_eq!(w.sees(w.ana, w.ana).await["status"], "invisible");
    let (_, me) = w.call(w.ana, "GET", "/users/@me/presence", json!({})).await;
    assert_eq!(me["status"], "invisible");
    w.clean().await;
}

#[tokio::test]
async fn nobody_changes_the_state_of_others() {
    let mut w = world().await;
    w.ok(w.ana, "POST", "/users/@me/heartbeat", json!({})).await;
    for path in [
        format!("/users/{}/stream-status", w.ana),
        format!("/guilds/{}/track", w.guild),
        format!("/guilds/{}/untrack", w.guild),
        "/users/@me/offline".into(),
    ] {
        let (status, _) = w.call(w.beto, "POST", &path, json!({ "live": true })).await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{path}");
    }
    assert_eq!(w.sees(w.beto, w.ana).await.get("streamingLive"), None);

    let path = format!("/guilds/{}/online", w.guild);
    let (status, _) = w.call(w.stranger, "GET", &path, json!({})).await;
    assert_eq!(status, StatusCode::FORBIDDEN);

    // Written by the Go process when Twitch notifies it.
    let _: () = w
        .redis
        .hset_multiple(
            format!("nexe:presence:{}", w.ana),
            &[
                ("streamingLive", "true"),
                ("streamGame", "Hades"),
                ("streamViewers", "12"),
                ("streamStartedAt", "2026-12-24T20:00:00Z"),
            ],
        )
        .await
        .unwrap();
    let ids = json!({ "guildIds": [w.guild, Uuid::new_v4()] });
    let (_, mine) = w.call(w.beto, "POST", "/guilds/live", ids.clone()).await;
    assert_eq!(mine, json!({ "guildIds": [w.guild] }));
    let (_, theirs) = w.call(w.stranger, "POST", "/guilds/live", ids).await;
    assert_eq!(theirs, json!({ "guildIds": [] }));
    let (_, list) = w
        .call(
            w.beto,
            "POST",
            "/users/bulk-presence",
            json!({ "userIds": [w.ana] }),
        )
        .await;
    assert_eq!(list[0]["streamViewers"], 12);
    assert_eq!(list[0]["streamStartedAt"], "2026-12-24T20:00:00Z");
    w.clean().await;
}

#[tokio::test]
async fn changes_are_announced_to_their_servers() {
    let w = world().await;
    let client = redis::Client::open(var("NEXE_TEST_REDIS_URL")).unwrap();
    let mut inbox = client.get_async_pubsub().await.unwrap();
    inbox
        .subscribe(format!("nexe:events:guild:{}", w.guild))
        .await
        .unwrap();
    // Connecting is a change; the next heartbeat is not.
    w.ok(w.ana, "POST", "/users/@me/heartbeat", json!({})).await;
    w.ok(w.ana, "POST", "/users/@me/heartbeat", json!({})).await;
    w.ok(
        w.ana,
        "PATCH",
        "/users/@me/presence",
        json!({ "status": "idle" }),
    )
    .await;
    w.ok(
        w.ana,
        "PATCH",
        "/users/@me/presence",
        json!({ "status": "invisible" }),
    )
    .await;
    let mut inbox = inbox.on_message();
    for want in ["online", "idle", "offline"] {
        let msg = tokio::time::timeout(Duration::from_secs(2), inbox.next())
            .await
            .unwrap()
            .unwrap();
        let e: Value = serde_json::from_str(&msg.get_payload::<String>().unwrap()).unwrap();
        assert_eq!(
            e,
            json!({ "type": "PRESENCE_UPDATE", "guildId": w.guild,
                    "data": { "userId": w.ana, "status": want } })
        );
    }
    drop(inbox);
    w.clean().await;
}

#[tokio::test]
async fn rejects_bad_input() {
    let w = world().await;
    let many: Vec<_> = (0..101).map(|_| Uuid::new_v4()).collect();
    for (method, path, body) in [
        (
            "PATCH",
            "/users/@me/presence",
            json!({ "status": "bailando" }),
        ),
        ("PATCH", "/users/@me/presence", json!({})),
        (
            "PATCH",
            "/users/@me/presence",
            json!({ "status": "dnd", "clearAfter": -1 }),
        ),
        (
            "PATCH",
            "/users/@me/presence",
            json!({ "status": "dnd", "clearAfter": 99_999 }),
        ),
        (
            "PATCH",
            "/users/@me/status",
            json!({ "customText": "a".repeat(129) }),
        ),
        ("POST", "/users/bulk-presence", json!({ "userIds": [] })),
        ("POST", "/users/bulk-presence", json!({ "userIds": ["x"] })),
        ("POST", "/users/bulk-presence", json!({ "userIds": many })),
        ("POST", "/guilds/live", json!({ "guildIds": [] })),
        ("GET", "/users/nadie/presence", json!({})),
    ] {
        let (status, answer) = w.call(w.ana, method, path, body.clone()).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{path} {body}: {answer}");
        assert!(answer["error"]["code"].is_string());
    }
    w.clean().await;
}
