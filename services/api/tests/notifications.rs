//! Notifications, against a real Redis and the test database.

#![allow(clippy::unwrap_used, clippy::panic)]

mod common;

use axum::{
    body::Bytes,
    extract::State,
    http::{HeaderMap, StatusCode},
    routing::post,
    Router,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD as B64, Engine};
use common::{api_with, req, send, token_for, var};
use futures_util::StreamExt;
use nexe_api::notifications::{digest::Mail, push::Push, worker::Worker};
use nexe_http::outbound::Outbound;
use serde_json::{json, Value};
use std::{sync::Arc, time::Duration};
use tokio::sync::mpsc;
use uuid::Uuid;

const VAPID: &str = "RS0WdYWWo1HajXg3NZR1olzCf31i-ZBGDkFyCs7j1jw";

struct World {
    app: Router,
    db: sqlx::PgPool,
    worker: Worker,
    guild: Uuid,
    channel: Uuid,
    role: Uuid,
    ana: Uuid,
    beto: Uuid,
    caro: Uuid,
    stranger: Uuid,
}

/// Ana, Beto and Caro share a server where Caro has a role.
async fn world() -> World {
    world_with(None).await
}

async fn world_with(mail: Option<Mail>) -> World {
    let db = sqlx::PgPool::connect(&var("NEXE_TEST_DB_URL"))
        .await
        .unwrap();
    let [guild, channel, role, ana, beto, caro, stranger] = std::array::from_fn(|_| Uuid::new_v4());
    let push =
        Arc::new(Push::new(VAPID, "mailto:a@example.com", Outbound::new().unwrap()).unwrap());
    let world = World {
        app: api_with("http://127.0.0.1:1", Some(push.clone()), mail.map(Arc::new)).await,
        worker: Worker {
            db: db.clone(),
            redis: common::guard().await.redis.clone(),
            push: Some(push),
        },
        db,
        guild,
        channel,
        role,
        ana,
        beto,
        caro,
        stranger,
    };
    world
        .sql(&format!(
            "INSERT INTO guilds (id, name, owner_id) VALUES ('{guild}', 'Prueba', '{ana}');
             INSERT INTO channels (id, guild_id, name, type) VALUES ('{channel}', '{guild}', 'general', 'text');
             INSERT INTO roles (id, guild_id, name) VALUES ('{role}', '{guild}', 'Mods');
             INSERT INTO guild_members (guild_id, user_id) VALUES ('{guild}', '{ana}'), ('{guild}', '{beto}'), ('{guild}', '{caro}');
             INSERT INTO member_roles (member_id, role_id)
               SELECT id, '{role}' FROM guild_members WHERE guild_id = '{guild}' AND user_id = '{caro}';"
        ))
        .await;
    world
}

impl World {
    async fn sql(&self, query: &str) {
        sqlx::raw_sql(query).execute(&self.db).await.unwrap();
    }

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

    async fn get(&self, who: Uuid, path: &str) -> Value {
        let (status, body) = self.call(who, "GET", path, json!({})).await;
        assert_eq!(status, StatusCode::OK, "{path}: {body}");
        body
    }

    fn event(&self, author: &str, content: &str, reply_to: Option<Uuid>) -> String {
        json!({
            "type": "MESSAGE_CREATE", "guildId": self.guild, "channelId": self.channel, "userId": author,
            "data": { "id": Uuid::new_v4(), "channelId": self.channel, "authorId": author,
                      "content": content, "type": "default", "replyToId": reply_to },
        })
        .to_string()
    }

    async fn says(&self, author: Uuid, content: &str) {
        let event = self.event(&author.to_string(), content, None);
        self.worker.handle(event.as_bytes()).await;
    }

    /// Kinds of everything in the inbox, and empties it.
    async fn got(&self, who: Uuid) -> Vec<String> {
        let list = self.get(who, "/notifications").await;
        self.sql(&format!(
            "DELETE FROM notifications WHERE user_id = '{who}'"
        ))
        .await;
        list.as_array()
            .unwrap()
            .iter()
            .map(|n| n["type"].as_str().unwrap().to_owned())
            .collect()
    }

    async fn level(&self, who: Uuid, body: Value) {
        let path = format!("/notifications/preferences/{}", self.guild);
        let (status, answer) = self.call(who, "PUT", &path, body).await;
        assert_eq!(status, StatusCode::OK, "{answer}");
    }

    async fn clean(self) {
        let Self {
            guild,
            ana,
            beto,
            caro,
            ..
        } = self;
        self.sql(&format!(
            "DELETE FROM notifications WHERE guild_id = '{guild}';
             DELETE FROM notification_preferences WHERE guild_id = '{guild}';
             DELETE FROM messages WHERE channel_id IN (SELECT id FROM channels WHERE guild_id = '{guild}');
             DELETE FROM push_subscriptions WHERE user_id IN ('{ana}', '{beto}', '{caro}');
             DELETE FROM guilds WHERE id = '{guild}';"
        ))
        .await;
    }
}

const NONE: [&str; 0] = [];

#[tokio::test]
async fn each_one_gets_what_concerns_them() {
    let w = world().await;
    w.says(w.ana, "hola a todos").await;
    assert_eq!(w.got(w.beto).await, NONE);

    // Themselves and people outside the server are never notified.
    w.says(
        w.ana,
        &format!("<@{}> <@{}> <@{}>", w.beto, w.ana, w.stranger),
    )
    .await;
    assert_eq!(w.got(w.beto).await, ["mention"]);
    assert_eq!(w.got(w.ana).await, NONE);
    assert_eq!(w.got(w.stranger).await, NONE);

    // A role only reaches who has it.
    w.says(w.ana, &format!("<@&{}>", w.role)).await;
    assert_eq!(w.got(w.caro).await, ["role_mention"]);
    assert_eq!(w.got(w.beto).await, NONE);

    w.says(w.ana, "@everyone").await;
    assert_eq!(w.got(w.beto).await, ["everyone"]);
    assert_eq!(w.got(w.caro).await, ["everyone"]);
    assert_eq!(w.got(w.ana).await, NONE);

    // Replying to Beto.
    let original = Uuid::new_v4();
    w.sql(&format!(
        "INSERT INTO messages (id, channel_id, author_id, content) VALUES ('{original}', '{}', '{}', 'hola')",
        w.channel, w.beto
    ))
    .await;
    let reply = w.event(&w.ana.to_string(), "qué tal", Some(original));
    w.worker.handle(reply.as_bytes()).await;
    assert_eq!(w.got(w.beto).await, ["reply"]);
    assert_eq!(w.got(w.caro).await, NONE);

    // Messages without author (bridge, server) and broken events do nothing.
    w.worker
        .handle(w.event("", "@everyone", None).as_bytes())
        .await;
    for bad in [
        "",
        "{}",
        r#"{"type":"MESSAGE_CREATE","guildId":"x","data":{}}"#,
    ] {
        w.worker.handle(bad.as_bytes()).await;
    }
    assert_eq!(w.got(w.beto).await, NONE);
    w.clean().await;
}

#[tokio::test]
async fn levels_apply_by_server_and_by_channel() {
    let w = world().await;
    let mention = format!("<@{}>", w.beto);
    let here = format!(
        "/notifications/preferences/{}?channelId={}",
        w.guild, w.channel
    );
    assert_eq!(w.get(w.beto, &here).await["level"], "mentions");

    w.level(w.beto, json!({ "level": "nothing" })).await;
    w.says(w.ana, &mention).await;
    assert_eq!(w.got(w.beto).await, NONE);
    assert_eq!(w.get(w.beto, &here).await["level"], "nothing");

    // The channel's choice wins, and "all" means every message.
    w.level(w.beto, json!({ "level": "all", "channelId": w.channel }))
        .await;
    w.says(w.ana, "un mensaje cualquiera").await;
    assert_eq!(w.got(w.beto).await, ["message"]);
    assert_eq!(w.got(w.caro).await, NONE);

    w.level(
        w.beto,
        json!({ "level": "nothing", "channelId": w.channel }),
    )
    .await;
    w.level(w.beto, json!({ "level": "all" })).await;
    w.says(w.ana, &mention).await;
    assert_eq!(w.got(w.beto).await, NONE);

    let path = format!("/notifications/preferences/{}", w.guild);
    let general = w.get(w.beto, &path).await;
    assert_eq!(general["level"], "all");
    assert!(general.get("channelId").is_none());

    for (who, body, status) in [
        (w.beto, json!({ "level": "cualquiera" }), 400),
        (w.beto, json!({ "level": "all", "otro": 1 }), 400),
        (w.beto, json!({ "level": "all", "channelId": w.guild }), 404),
        (w.stranger, json!({ "level": "all" }), 403),
    ] {
        let (got, answer) = w.call(who, "PUT", &path, body).await;
        assert_eq!(got.as_u16(), status, "{answer}");
        assert!(answer["error"]["code"].is_string());
    }
    w.clean().await;
}

#[tokio::test]
async fn the_inbox_is_private() {
    let w = world().await;
    for _ in 0..3 {
        w.says(w.ana, &format!("<@{}> {}", w.beto, "ñ".repeat(300)))
            .await;
    }
    let list = w.get(w.beto, "/notifications?unread=true").await;
    assert_eq!(list.as_array().unwrap().len(), 3);
    let first = &list[0];
    assert_eq!(first["authorId"], json!(w.ana));
    assert_eq!(first["read"], false);
    assert!(first["content"].as_str().unwrap().ends_with("ñ..."));
    let id = first["id"].as_str().unwrap();

    // Somebody else's: it cannot be read nor deleted.
    let (status, _) = w
        .call(
            w.caro,
            "POST",
            &format!("/notifications/{id}/read"),
            json!({}),
        )
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    w.call(w.caro, "DELETE", &format!("/notifications/{id}"), json!({}))
        .await;
    let count = || async { w.get(w.beto, "/notifications/unread-count").await["count"].clone() };
    assert_eq!(count().await, 3);

    let (status, _) = w
        .call(
            w.beto,
            "POST",
            &format!("/notifications/{id}/read"),
            json!({}),
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(count().await, 2);
    w.call(w.beto, "DELETE", &format!("/notifications/{id}"), json!({}))
        .await;
    assert_eq!(
        w.get(w.beto, "/notifications")
            .await
            .as_array()
            .unwrap()
            .len(),
        2
    );
    w.call(w.beto, "POST", "/notifications/read-all", json!({}))
        .await;
    assert_eq!(count().await, 0);
    assert_eq!(w.get(w.beto, "/notifications?unread=true").await, json!([]));
    w.clean().await;
}

#[tokio::test]
async fn it_listens_to_redis_and_tells_the_app() {
    let w = world().await;
    let client = redis::Client::open(var("NEXE_TEST_REDIS_URL")).unwrap();
    let mut events = client.get_async_pubsub().await.unwrap();
    events
        .subscribe(format!("nexe:notifications:user:{}", w.beto))
        .await
        .unwrap();
    let task = tokio::spawn(w.worker.clone().run(client));

    let event = w.event(&w.ana.to_string(), &format!("hola <@{}>", w.beto), None);
    let mut redis = w.worker.redis.clone();
    let channel = format!("nexe:events:guild:{}", w.guild);
    for _ in 0..50 {
        // Zero until the worker is listening.
        let n: i64 = redis::cmd("PUBLISH")
            .arg(&channel)
            .arg(&event)
            .query_async(&mut redis)
            .await
            .unwrap();
        if n > 0 {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    let got = tokio::time::timeout(Duration::from_secs(5), events.on_message().next())
        .await
        .unwrap()
        .unwrap();
    let got: Value = serde_json::from_slice(got.get_payload_bytes()).unwrap();
    assert_eq!(got["type"], "NOTIFICATION_CREATE");
    assert_eq!(got["data"]["type"], "mention");
    assert_eq!(got["data"]["userId"], json!(w.beto));
    assert!(got["data"]["createdAt"].as_str().unwrap().starts_with("20"));
    task.abort();
    w.clean().await;
}

type Received = (HeaderMap, Bytes);

/// A server that answers `status` and keeps what it is sent.
async fn fake(status: StatusCode) -> (String, mpsc::UnboundedReceiver<Received>) {
    let (tx, rx) = mpsc::unbounded_channel();
    let app = Router::new()
        .route(
            "/x",
            post(
                move |State(tx): State<mpsc::UnboundedSender<Received>>,
                      headers: HeaderMap,
                      body: Bytes| async move {
                    tx.send((headers, body)).unwrap();
                    status
                },
            ),
        )
        .with_state(tx);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/x", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (url, rx)
}

async fn next(rx: &mut mpsc::UnboundedReceiver<Received>) -> Received {
    tokio::time::timeout(Duration::from_secs(5), rx.recv())
        .await
        .unwrap()
        .unwrap()
}

#[tokio::test]
async fn push_reaches_the_browser_encrypted() {
    let w = world().await;
    let key = w.get(w.beto, "/push/vapid-key").await["publicKey"].clone();
    assert_eq!(B64.decode(key.as_str().unwrap()).unwrap().len(), 65);

    let secret = web_push_native::p256::SecretKey::from_slice(&[7; 32]).unwrap();
    let auth = [9u8; 16];
    let p256dh = B64.encode(secret.public_key().to_sec1_bytes());
    let endpoint = format!("https://web.push.apple.com/{}", w.beto);
    let body = |endpoint: &str| json!({ "endpoint": endpoint, "p256dh": p256dh, "auth": B64.encode(auth) });
    let (status, answer) = w
        .call(
            w.beto,
            "POST",
            "/push/subscribe",
            body("http://127.0.0.1:6379/x"),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{answer}");
    let (status, answer) = w
        .call(w.beto, "POST", "/push/subscribe", body(&endpoint))
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{answer}");

    // From here on the "browser" is this test.
    let (url, mut inbox) = fake(StatusCode::GONE).await;
    w.sql(&format!(
        "UPDATE push_subscriptions SET endpoint = '{url}' WHERE user_id = '{}'",
        w.beto
    ))
    .await;
    w.says(w.ana, &format!("<@{}> 🎉", w.beto)).await;
    let (headers, sealed) = next(&mut inbox).await;
    assert_eq!(headers["content-encoding"], "aes128gcm");
    assert!(headers["authorization"]
        .to_str()
        .unwrap()
        .ends_with(key.as_str().unwrap()));
    let plain = web_push_native::decrypt(sealed.to_vec(), &secret, &auth).unwrap();
    let plain: Value = serde_json::from_slice(&plain).unwrap();
    assert!(plain["body"].as_str().unwrap().ends_with("🎉"));

    // It answered "gone", so it is forgotten.
    let mut left = 1i64;
    for _ in 0..50 {
        left = sqlx::query_scalar("SELECT COUNT(*) FROM push_subscriptions WHERE user_id = $1")
            .bind(w.beto)
            .fetch_one(&w.db)
            .await
            .unwrap();
        if left == 0 {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert_eq!(left, 0);
    w.clean().await;
}

#[tokio::test]
async fn the_summary_is_only_for_this_machine() {
    let (url, mut inbox) = fake(StatusCode::OK).await;
    let w = world_with(Some(Mail {
        api_key: "clave".into(),
        from: "Nexe <a@example.com>".into(),
        app_url: "https://app.example".into(),
        endpoint: url,
        http: Outbound::new().unwrap(),
    }))
    .await;
    let name = format!("b_{}", &w.beto.simple().to_string()[..12]);
    let email = format!("{name}@example.com");
    w.sql(&format!(
        "INSERT INTO users (id, username, email, email_verified) VALUES ('{}', '{name}', '{email}', true)",
        w.beto
    ))
    .await;
    for _ in 0..3 {
        w.says(w.ana, &format!("<@{}>", w.beto)).await;
    }
    let path = "/notifications/digest/send";
    let outside = req("POST", path, &[("x-real-ip", "8.8.8.8")], "");
    assert_eq!(send(&w.app, outside).await.0, StatusCode::NOT_FOUND);
    let (status, _, body) = send(&w.app, req("POST", path, &[], "")).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    loop {
        let (headers, body) = next(&mut inbox).await;
        let body: Value = serde_json::from_slice(&body).unwrap();
        if body["to"][0] == json!(email) {
            assert_eq!(headers["authorization"], "Bearer clave");
            assert!(body["html"]
                .as_str()
                .unwrap()
                .contains("<strong>3</strong>"));
            break;
        }
    }
    w.sql(&format!("DELETE FROM users WHERE id = '{}'", w.beto))
        .await;
    w.clean().await;
}
