//! Behaviour every route depends on: sessions, access, limits, forwarding.
//! Needs `NEXE_TEST_DB_URL` and `NEXE_TEST_REDIS_URL`; fails without them.

#![allow(clippy::unwrap_used, clippy::panic)]

use axum::{
    body::Body,
    extract::{ConnectInfo, Request},
    http::{HeaderMap, HeaderValue, Method, StatusCode},
    routing::{any, get, post},
    Json, Router,
};
use http_body_util::BodyExt;
use jsonwebtoken::{encode, EncodingKey, Header};
use nexe_api::{router, App};
use nexe_auth::{Session, TokenVerifier};
use nexe_http::{extract, proxy::Legacy, Access, Guard, RateLimit, Routes};
use redis::AsyncCommands;
use serde_json::{json, Value};
use std::{net::SocketAddr, sync::Arc};
use tower::ServiceExt;
use uuid::Uuid;

const SECRET: &str = "test-secret-test-secret-test-secret";

fn var(key: &str) -> String {
    std::env::var(key).unwrap_or_else(|_| panic!("{key} is required to run these tests"))
}

async fn guard() -> Arc<Guard> {
    let client = redis::Client::open(var("NEXE_TEST_REDIS_URL")).unwrap();
    Arc::new(Guard {
        tokens: TokenVerifier::new(SECRET).unwrap(),
        redis: client.get_connection_manager().await.unwrap(),
    })
}

/// Pretends to be the Go gateway: echoes what it receives.
async fn fake_legacy() -> String {
    async fn echo(
        method: Method,
        uri: axum::http::Uri,
        headers: HeaderMap,
        body: String,
    ) -> impl axum::response::IntoResponse {
        let h: serde_json::Map<String, Value> = headers
            .iter()
            .map(|(k, v)| (k.to_string(), json!(v.to_str().unwrap())))
            .collect();
        (
            StatusCode::IM_A_TEAPOT,
            [
                ("access-control-allow-origin", "https://evil.example"),
                ("x-from", "go"),
            ],
            Json(
                json!({ "method": method.as_str(), "uri": uri.to_string(), "headers": h, "body": body }),
            ),
        )
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, Router::new().fallback(any(echo))).await });
    format!("http://{addr}")
}

async fn api(legacy: &str) -> Router {
    let app = App {
        db: sqlx::PgPool::connect(&var("NEXE_TEST_DB_URL"))
            .await
            .unwrap(),
        guard: guard().await,
        legacy: Legacy::new(legacy.parse().unwrap()),
    };
    router(
        app,
        HeaderValue::from_static("https://app.example"),
        Arc::new(|| "metrics".into()),
    )
}

fn token(tier: &str, jti: Uuid) -> String {
    let exp = jsonwebtoken::get_current_timestamp() + 60;
    let claims = json!({ "sub": Uuid::new_v4(), "jti": jti, "username": "ana", "email": "", "tier": tier, "exp": exp });
    encode(
        &Header::default(),
        &claims,
        &EncodingKey::from_secret(SECRET.as_bytes()),
    )
    .unwrap()
}

fn req(method: &str, uri: &str, headers: &[(&str, &str)], body: &str) -> Request {
    let mut b = Request::builder().method(method).uri(uri);
    for (k, v) in headers {
        b = b.header(*k, *v);
    }
    let mut r = b.body(Body::from(body.to_owned())).unwrap();
    r.extensions_mut()
        .insert(ConnectInfo::<SocketAddr>("127.0.0.1:9999".parse().unwrap()));
    r
}

async fn send(app: &Router, r: Request) -> (StatusCode, HeaderMap, Value) {
    let res = app.clone().oneshot(r).await.unwrap();
    let (parts, body) = res.into_parts();
    let bytes = body.collect().await.unwrap().to_bytes();
    let v = serde_json::from_slice(&bytes)
        .unwrap_or_else(|_| Value::String(String::from_utf8_lossy(&bytes).into()));
    (parts.status, parts.headers, v)
}

#[tokio::test]
async fn forwards_what_is_not_migrated() {
    let app = api(&fake_legacy().await).await;
    let (status, headers, body) = send(
        &app,
        req(
            "PATCH",
            "/channels/1?x=%20a&y=2",
            &[
                ("x-real-ip", "8.8.8.8"),
                ("authorization", "Bearer abc"),
                ("x-user-id", "somebody-else"),
                ("x-username", "root"),
                ("x-tier-max-emojis", "9999"),
                ("origin", "https://app.example"),
            ],
            r#"{"name":"ñ"}"#,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::IM_A_TEAPOT);
    assert_eq!(headers["x-from"], "go");
    assert_eq!(
        headers
            .get_all("access-control-allow-origin")
            .iter()
            .count(),
        1
    );
    assert_eq!(
        headers["access-control-allow-origin"],
        "https://app.example"
    );
    assert_eq!(body["method"], "PATCH");
    assert_eq!(body["uri"], "/channels/1?x=%20a&y=2");
    assert_eq!(body["body"], r#"{"name":"ñ"}"#);
    let h = &body["headers"];
    assert_eq!(h["x-real-ip"], "8.8.8.8");
    assert_eq!(h["authorization"], "Bearer abc");
    for gone in ["x-user-id", "x-username", "x-tier-max-emojis"] {
        assert!(h.get(gone).is_none(), "{gone} was forwarded");
    }
}

#[tokio::test]
async fn forwards_large_bodies_and_methods_missing_here() {
    let app = api(&fake_legacy().await).await;
    let big = "a".repeat(1024 * 1024);
    let (status, _, body) = send(&app, req("POST", "/upload/attachment", &[], &big)).await;
    assert_eq!(status, StatusCode::IM_A_TEAPOT);
    assert_eq!(body["body"].as_str().unwrap().len(), big.len());
    // /health exists here only as GET.
    let (status, _, _) = send(&app, req("DELETE", "/health", &[], "")).await;
    assert_eq!(status, StatusCode::IM_A_TEAPOT);
}

#[tokio::test]
async fn a_forwarded_request_never_looks_internal() {
    let app = api(&fake_legacy().await).await;
    let (_, _, body) = send(&app, req("GET", "/anything", &[], "")).await;
    assert_eq!(body["headers"]["x-real-ip"], "127.0.0.1");
    for path in ["/internal/xp", "/%69nternal/xp", "//internal/xp"] {
        let (status, _, body) = send(&app, req("POST", path, &[], "{}")).await;
        assert_eq!(
            (status, &body["error"]["code"]),
            (StatusCode::NOT_FOUND, &json!("not_found")),
            "{path}"
        );
    }
}

#[tokio::test]
async fn answers_502_when_go_is_down() {
    let app = api("http://127.0.0.1:1").await;
    let (status, _, body) = send(&app, req("GET", "/guilds/me", &[], "")).await;
    assert_eq!(status, StatusCode::BAD_GATEWAY);
    assert_eq!(
        body,
        json!({ "error": { "code": "proxy_error", "message": "service unavailable" } })
    );
}

#[tokio::test]
async fn health_and_metrics() {
    let app = api("http://127.0.0.1:1").await;
    assert_eq!(
        send(&app, req("GET", "/health", &[], "")).await.0,
        StatusCode::OK
    );
    assert_eq!(
        send(&app, req("GET", "/health/ready", &[], "")).await.0,
        StatusCode::OK
    );
    assert_eq!(
        send(&app, req("GET", "/metrics", &[], "")).await.0,
        StatusCode::OK
    );
    let outside = [("x-real-ip", "8.8.8.8")];
    assert_eq!(
        send(&app, req("GET", "/health/ready", &outside, ""))
            .await
            .0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        send(&app, req("GET", "/metrics", &outside, "")).await.0,
        StatusCode::NOT_FOUND
    );
}

#[tokio::test]
async fn cors_only_for_known_origins() {
    let app = api("http://127.0.0.1:1").await;
    for (origin, allowed) in [
        ("tauri://localhost", true),
        ("null", true),
        ("https://evil.example", false),
    ] {
        let (status, headers, _) = send(
            &app,
            req(
                "OPTIONS",
                "/guilds",
                &[
                    ("origin", origin),
                    ("access-control-request-method", "POST"),
                ],
                "",
            ),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(
            headers.contains_key("access-control-allow-origin"),
            allowed,
            "{origin}"
        );
    }
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {
    name: String,
}

async fn sample() -> Router {
    Routes::<()>::new(guard().await)
        .route(
            "/user",
            Access::User,
            get(|s: axum::Extension<Session>| async move { s.username().to_owned() }),
        )
        .route("/bot", Access::Bot, get(|| async {}))
        .route("/internal-only", Access::Internal, get(|| async {}))
        .route(
            "/json",
            Access::Public,
            post(|extract::Json(i): extract::Json<Input>| async move { i.name }),
        )
        .limited(
            "/limited",
            Access::Public,
            RateLimit::per_minute(2),
            get(|| async {}),
        )
        .into_router()
}

#[tokio::test]
async fn sessions() {
    let app = sample().await;
    let jti = Uuid::new_v4();
    let user = format!("Bearer {}", token("free", jti));
    let bot = format!("bearer {}", token("bot", Uuid::new_v4()));

    let (status, _, body) = send(&app, req("GET", "/user", &[("authorization", &user)], "")).await;
    assert_eq!((status, body), (StatusCode::OK, json!("ana")));

    for (path, auth, want) in [
        ("/user", None, StatusCode::UNAUTHORIZED),
        ("/user", Some("Bearer nope"), StatusCode::UNAUTHORIZED),
        ("/user", Some("Basic abc"), StatusCode::UNAUTHORIZED),
        ("/user", Some(bot.as_str()), StatusCode::FORBIDDEN),
        ("/bot", Some(user.as_str()), StatusCode::FORBIDDEN),
        ("/bot", Some(bot.as_str()), StatusCode::OK),
    ] {
        let headers: Vec<_> = auth.iter().map(|a| ("authorization", *a)).collect();
        assert_eq!(
            send(&app, req("GET", path, &headers, "")).await.0,
            want,
            "{path} {auth:?}"
        );
    }

    // Closing the session must take effect at once.
    let mut redis = guard().await.redis.clone();
    let _: () = redis
        .set_ex(format!("nexe:jwt_blacklist:{jti}"), 1, 60)
        .await
        .unwrap();
    let (status, _, body) = send(&app, req("GET", "/user", &[("authorization", &user)], "")).await;
    assert_eq!(
        (status, &body["error"]["message"]),
        (StatusCode::UNAUTHORIZED, &json!("token has been revoked"))
    );
}

#[tokio::test]
async fn internal_routes_do_not_exist_outside() {
    let app = sample().await;
    assert_eq!(
        send(&app, req("GET", "/internal-only", &[], "")).await.0,
        StatusCode::OK
    );
    let (status, _, _) = send(
        &app,
        req("GET", "/internal-only", &[("x-real-ip", "8.8.8.8")], ""),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn bad_input_has_the_common_error_shape() {
    let app = sample().await;
    let json_type = [("content-type", "application/json")];
    for bad in [
        "",
        "{",
        "[]",
        "{}",
        r#"{"name":1}"#,
        r#"{"name":"a","extra":1}"#,
    ] {
        let (status, _, body) = send(&app, req("POST", "/json", &json_type, bad)).await;
        assert_eq!(
            (status, &body["error"]["code"]),
            (StatusCode::BAD_REQUEST, &json!("invalid_body")),
            "{bad}"
        );
    }
    let huge = format!(r#"{{"name":"{}"}}"#, "a".repeat(3 * 1024 * 1024));
    let (status, _, body) = send(&app, req("POST", "/json", &json_type, &huge)).await;
    assert_eq!(
        (status, &body["error"]["code"]),
        (StatusCode::PAYLOAD_TOO_LARGE, &json!("body_too_large"))
    );
}

#[tokio::test]
async fn limits_each_client_separately() {
    let app = sample().await;
    // Random address, so repeated runs do not share the counter.
    let ip = std::net::Ipv6Addr::from(Uuid::new_v4().as_u128()).to_string();
    let one = [("x-real-ip", ip.as_str())];
    for want in [
        StatusCode::OK,
        StatusCode::OK,
        StatusCode::TOO_MANY_REQUESTS,
    ] {
        let (status, headers, _) = send(&app, req("GET", "/limited", &one, "")).await;
        assert_eq!(status, want);
        if want == StatusCode::TOO_MANY_REQUESTS {
            let wait: u64 = headers["retry-after"].to_str().unwrap().parse().unwrap();
            assert!((1..=60).contains(&wait));
        }
    }
    let ip = std::net::Ipv6Addr::from(Uuid::new_v4().as_u128()).to_string();
    let (status, _, _) = send(&app, req("GET", "/limited", &[("x-real-ip", &ip)], "")).await;
    assert_eq!(status, StatusCode::OK);
}
