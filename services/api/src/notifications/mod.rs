//! Inbox, what each person wants to hear about, browser push and the summary
//! by email.

pub mod digest;
pub mod push;
mod store;
pub mod worker;

use crate::App;
use axum::{
    extract::State,
    http::StatusCode,
    routing::{delete, get, post},
    Extension,
};
use nexe_auth::Session;
use nexe_domain::notifications::Level;
use nexe_events::Notification;
use nexe_http::{
    extract::{Json, Path, Query},
    Access, ApiError, ApiResult, Routes,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;

pub fn routes(routes: Routes<App>) -> Routes<App> {
    use Access::{Internal, User};
    routes
        .route("/notifications", User, get(inbox))
        .route("/notifications/unread-count", User, get(unread_count))
        .route("/notifications/read-all", User, post(read_all))
        .route("/notifications/{id}/read", User, post(read))
        .route("/notifications/{id}", User, delete(remove))
        .route(
            "/notifications/preferences/{guildId}",
            User,
            get(preference).put(set_preference),
        )
        .route("/notifications/digest/send", Internal, post(send_digest))
        .route("/push/vapid-key", User, get(push_key))
        .route("/push/subscribe", User, post(subscribe))
        .route("/push/unsubscribe", User, post(unsubscribe))
}

fn done() -> axum::Json<Value> {
    axum::Json(json!({ "status": "ok" }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct InboxQuery {
    #[serde(default)]
    unread: bool,
}

async fn inbox(
    State(app): State<App>,
    Extension(me): Extension<Session>,
    Query(q): Query<InboxQuery>,
) -> ApiResult<axum::Json<Vec<Notification>>> {
    store::inbox(&app.db, me.id(), q.unread)
        .await
        .map(axum::Json)
        .map_err(ApiError::unavailable)
}

async fn unread_count(
    State(app): State<App>,
    Extension(me): Extension<Session>,
) -> ApiResult<axum::Json<Value>> {
    let count = store::unread(&app.db, me.id())
        .await
        .map_err(ApiError::unavailable)?;
    Ok(axum::Json(json!({ "count": count })))
}

async fn read(
    State(app): State<App>,
    Extension(me): Extension<Session>,
    Path(id): Path<Uuid>,
) -> ApiResult<axum::Json<Value>> {
    let found = store::mark_read(&app.db, me.id(), id)
        .await
        .map_err(ApiError::unavailable)?;
    found.then(done).ok_or_else(ApiError::not_found)
}

async fn read_all(
    State(app): State<App>,
    Extension(me): Extension<Session>,
) -> ApiResult<axum::Json<Value>> {
    store::mark_all_read(&app.db, me.id())
        .await
        .map_err(ApiError::unavailable)?;
    Ok(done())
}

/// Deleting one that is already gone is fine.
async fn remove(
    State(app): State<App>,
    Extension(me): Extension<Session>,
    Path(id): Path<Uuid>,
) -> ApiResult<axum::Json<Value>> {
    store::delete(&app.db, me.id(), id)
        .await
        .map_err(ApiError::unavailable)?;
    Ok(done())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Preference {
    user_id: Uuid,
    guild_id: Uuid,
    #[serde(skip_serializing_if = "Option::is_none")]
    channel_id: Option<Uuid>,
    level: &'static str,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PreferenceQuery {
    channel_id: Option<Uuid>,
}

/// With `channelId`, the level that applies there, whoever set it.
async fn preference(
    State(app): State<App>,
    Extension(me): Extension<Session>,
    Path(guild): Path<Uuid>,
    Query(q): Query<PreferenceQuery>,
) -> ApiResult<axum::Json<Preference>> {
    check_place(&app, me.id(), guild, q.channel_id).await?;
    let level = store::level(&app.db, me.id(), guild, q.channel_id)
        .await
        .map_err(ApiError::unavailable)?;
    Ok(axum::Json(Preference {
        user_id: me.id(),
        guild_id: guild,
        channel_id: q.channel_id,
        level: level.as_str(),
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PreferenceInput {
    level: String,
    channel_id: Option<Uuid>,
}

async fn set_preference(
    State(app): State<App>,
    Extension(me): Extension<Session>,
    Path(guild): Path<Uuid>,
    Json(input): Json<PreferenceInput>,
) -> ApiResult<axum::Json<Preference>> {
    let level = Level::parse(&input.level).ok_or_else(|| {
        ApiError::bad_request("invalid_level", "level must be all, mentions or nothing")
    })?;
    check_place(&app, me.id(), guild, input.channel_id).await?;
    store::set_level(&app.db, me.id(), guild, input.channel_id, level)
        .await
        .map_err(ApiError::unavailable)?;
    Ok(axum::Json(Preference {
        user_id: me.id(),
        guild_id: guild,
        channel_id: input.channel_id,
        level: level.as_str(),
    }))
}

async fn check_place(app: &App, user: Uuid, guild: Uuid, channel: Option<Uuid>) -> ApiResult<()> {
    let (member, has_channel) = store::place(&app.db, user, guild, channel)
        .await
        .map_err(ApiError::unavailable)?;
    match (member, has_channel) {
        (false, _) => Err(ApiError::forbidden()),
        (true, false) => Err(ApiError::not_found()),
        (true, true) => Ok(()),
    }
}

async fn send_digest(State(app): State<App>) -> ApiResult<axum::Json<Value>> {
    let mail = app.mail.as_ref().ok_or_else(|| {
        ApiError::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "email_disabled",
            "email is not configured",
        )
    })?;
    let people = store::with_pending(&app.db)
        .await
        .map_err(ApiError::unavailable)?;
    let sent = digest::send_all(mail, &people).await;
    Ok(axum::Json(json!({ "status": "ok", "sent": sent })))
}

/// Empty when push is not configured.
async fn push_key(State(app): State<App>) -> axum::Json<Value> {
    let key = app.push.as_ref().map_or("", |p| p.public_key());
    axum::Json(json!({ "publicKey": key }))
}

fn push_disabled() -> ApiError {
    ApiError::new(
        StatusCode::SERVICE_UNAVAILABLE,
        "push_disabled",
        "web push not configured",
    )
}

async fn subscribe(
    State(app): State<App>,
    Extension(me): Extension<Session>,
    Json(input): Json<push::Subscription>,
) -> ApiResult<StatusCode> {
    app.push.as_ref().ok_or_else(push_disabled)?;
    input
        .check()
        .map_err(|why| ApiError::bad_request("invalid_subscription", why))?;
    store::subscribe(&app.db, me.id(), &input)
        .await
        .map_err(ApiError::unavailable)?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Endpoint {
    endpoint: String,
}

async fn unsubscribe(
    State(app): State<App>,
    Extension(me): Extension<Session>,
    Json(input): Json<Endpoint>,
) -> ApiResult<StatusCode> {
    store::unsubscribe(&app.db, me.id(), &input.endpoint)
        .await
        .map_err(ApiError::unavailable)?;
    Ok(StatusCode::NO_CONTENT)
}
