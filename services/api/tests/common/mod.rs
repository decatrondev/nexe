#![allow(dead_code, clippy::unwrap_used, clippy::panic)]

use axum::{
    body::Body,
    extract::{ConnectInfo, Request},
    http::{HeaderMap, HeaderValue, StatusCode},
    Router,
};
use http_body_util::BodyExt;
use jsonwebtoken::{encode, EncodingKey, Header};
use nexe_api::{
    notifications::{digest::Mail, push::Push},
    router, App,
};
use nexe_auth::TokenVerifier;
use nexe_http::{proxy::Legacy, Guard};
use serde_json::{json, Value};
use std::{net::SocketAddr, sync::Arc};
use tower::ServiceExt;
use uuid::Uuid;

pub const SECRET: &str = "test-secret-test-secret-test-secret";

pub fn var(key: &str) -> String {
    std::env::var(key).unwrap_or_else(|_| panic!("{key} is required to run these tests"))
}

pub async fn guard() -> Arc<Guard> {
    let client = redis::Client::open(var("NEXE_TEST_REDIS_URL")).unwrap();
    Arc::new(Guard {
        tokens: TokenVerifier::new(SECRET).unwrap(),
        redis: client.get_connection_manager().await.unwrap(),
    })
}

pub async fn api(legacy: &str) -> Router {
    api_with(legacy, None, None).await
}

pub async fn api_with(legacy: &str, push: Option<Arc<Push>>, mail: Option<Arc<Mail>>) -> Router {
    let app = App {
        db: sqlx::PgPool::connect(&var("NEXE_TEST_DB_URL"))
            .await
            .unwrap(),
        guard: guard().await,
        legacy: Legacy::new(legacy.parse().unwrap()),
        push,
        mail,
    };
    router(
        app,
        HeaderValue::from_static("https://app.example"),
        Arc::new(|| "metrics".into()),
    )
}

pub fn token(tier: &str, jti: Uuid) -> String {
    token_for(Uuid::new_v4(), tier, jti)
}

pub fn token_for(sub: Uuid, tier: &str, jti: Uuid) -> String {
    let exp = jsonwebtoken::get_current_timestamp() + 60;
    let claims =
        json!({ "sub": sub, "jti": jti, "username": "ana", "email": "", "tier": tier, "exp": exp });
    encode(
        &Header::default(),
        &claims,
        &EncodingKey::from_secret(SECRET.as_bytes()),
    )
    .unwrap()
}

pub fn req(method: &str, uri: &str, headers: &[(&str, &str)], body: &str) -> Request {
    let mut b = Request::builder().method(method).uri(uri);
    for (k, v) in headers {
        b = b.header(*k, *v);
    }
    let mut r = b.body(Body::from(body.to_owned())).unwrap();
    r.extensions_mut()
        .insert(ConnectInfo::<SocketAddr>("127.0.0.1:9999".parse().unwrap()));
    r
}

pub async fn send(app: &Router, r: Request) -> (StatusCode, HeaderMap, Value) {
    let res = app.clone().oneshot(r).await.unwrap();
    let (parts, body) = res.into_parts();
    let bytes = body.collect().await.unwrap().to_bytes();
    let v = serde_json::from_slice(&bytes)
        .unwrap_or_else(|_| Value::String(String::from_utf8_lossy(&bytes).into()));
    (parts.status, parts.headers, v)
}
