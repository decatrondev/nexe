//! Who is connected, with which status, and who is streaming.

mod store;

use crate::App;
use axum::{
    extract::State,
    http::StatusCode,
    routing::{get, patch, post, MethodRouter},
    Extension,
};
use nexe_auth::Session;
use nexe_domain::presence::{remembered_for, Custom, Status};
use nexe_events::Event;
use nexe_http::{
    extract::{Json, Path},
    Access, ApiError, ApiResult, Routes,
};
use serde::{Deserialize, Serialize};
use store::Presence;
use uuid::Uuid;

const MAX_IDS: usize = 100;

pub fn routes(routes: Routes<App>) -> Routes<App> {
    use Access::User;
    routes
        .route(
            "/users/@me/presence",
            User,
            get(own_presence).patch(set_presence),
        )
        .route("/users/@me/status", User, patch(set_custom))
        .route("/users/@me/heartbeat", User, post(heartbeat))
        .route("/users/{id}/presence", User, get(presence))
        .route("/users/bulk-presence", User, post(many))
        .route("/guilds/{id}/online", User, get(online))
        .route("/guilds/live", User, post(live))
        // Go exposed these to anybody with a session, who could then change
        // the state of other people. Only its own processes need them.
        .route("/users/@me/offline", User, closed())
        .route("/users/{id}/stream-status", User, closed())
        .route("/guilds/{id}/track", User, closed())
        .route("/guilds/{id}/untrack", User, closed())
}

fn closed() -> MethodRouter<App> {
    post(|| async { ApiError::not_found() })
}

async fn own_presence(
    State(app): State<App>,
    Extension(me): Extension<Session>,
) -> ApiResult<axum::Json<Presence>> {
    one(app, me.id(), me.id()).await
}

async fn presence(
    State(app): State<App>,
    Extension(me): Extension<Session>,
    Path(id): Path<Uuid>,
) -> ApiResult<axum::Json<Presence>> {
    one(app, me.id(), id).await
}

async fn one(app: App, viewer: Uuid, user: Uuid) -> ApiResult<axum::Json<Presence>> {
    store::get(&mut app.redis(), viewer, &[user])
        .await
        .map_err(ApiError::unavailable)?
        .pop()
        .map(axum::Json)
        .ok_or_else(ApiError::not_found)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PresenceInput {
    status: String,
    custom_text: Option<String>,
    custom_emoji: Option<String>,
    #[serde(default)]
    clear_after: u32,
}

async fn set_presence(
    State(app): State<App>,
    Extension(me): Extension<Session>,
    Json(input): Json<PresenceInput>,
) -> ApiResult<StatusCode> {
    let status = Status::parse(&input.status).ok_or_else(|| {
        ApiError::bad_request(
            "presence_error",
            format!("invalid status: {}", input.status),
        )
    })?;
    let remember = remembered_for(input.clear_after).ok_or_else(|| {
        ApiError::bad_request("presence_error", "clearAfter can be up to 43200 minutes")
    })?;
    let custom = match (&input.custom_text, &input.custom_emoji) {
        (None, None) => None,
        (text, emoji) => Some(parse_custom(
            text.as_deref().unwrap_or(""),
            emoji.as_deref().unwrap_or(""),
        )?),
    };
    store::set_status(&mut app.redis(), me.id(), status, remember, custom.as_ref())
        .await
        .map_err(ApiError::unavailable)?;
    let guilds = guilds_of(&app, me.id()).await?;
    announce(&app, me.id(), status, &guilds).await;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CustomInput {
    #[serde(default)]
    custom_text: String,
    #[serde(default)]
    custom_emoji: String,
}

async fn set_custom(
    State(app): State<App>,
    Extension(me): Extension<Session>,
    Json(input): Json<CustomInput>,
) -> ApiResult<StatusCode> {
    let custom = parse_custom(&input.custom_text, &input.custom_emoji)?;
    let mut redis = app.redis();
    store::set_custom(&mut redis, me.id(), &custom)
        .await
        .map_err(ApiError::unavailable)?;
    beat(&app, me.id()).await?;
    Ok(StatusCode::NO_CONTENT)
}

fn parse_custom(text: &str, emoji: &str) -> ApiResult<Custom> {
    Custom::new(text, emoji).map_err(|e| ApiError::bad_request("status_error", e.to_string()))
}

async fn heartbeat(
    State(app): State<App>,
    Extension(me): Extension<Session>,
) -> ApiResult<StatusCode> {
    beat(&app, me.id()).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn beat(app: &App, user: Uuid) -> ApiResult<()> {
    let guilds = guilds_of(app, user).await?;
    let changed = store::heartbeat(&mut app.redis(), user, &guilds)
        .await
        .map_err(ApiError::unavailable)?;
    if let Some(status) = changed {
        announce(app, user, status, &guilds).await;
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct UserIds {
    user_ids: Vec<Uuid>,
}

async fn many(
    State(app): State<App>,
    Extension(me): Extension<Session>,
    Json(input): Json<UserIds>,
) -> ApiResult<axum::Json<Vec<Presence>>> {
    check_amount(&input.user_ids)?;
    store::get(&mut app.redis(), me.id(), &input.user_ids)
        .await
        .map(axum::Json)
        .map_err(ApiError::unavailable)
}

async fn online(
    State(app): State<App>,
    Extension(me): Extension<Session>,
    Path(guild): Path<Uuid>,
) -> ApiResult<axum::Json<Vec<Presence>>> {
    if !guilds_of(&app, me.id()).await?.contains(&guild) {
        return Err(ApiError::forbidden());
    }
    store::online_in(&mut app.redis(), me.id(), guild)
        .await
        .map(axum::Json)
        .map_err(ApiError::unavailable)
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct GuildIds {
    guild_ids: Vec<Uuid>,
}

async fn live(
    State(app): State<App>,
    Extension(me): Extension<Session>,
    Json(input): Json<GuildIds>,
) -> ApiResult<axum::Json<GuildIds>> {
    if input.guild_ids.is_empty() {
        return Err(ApiError::bad_request(
            "invalid_body",
            "guildIds is required",
        ));
    }
    // Servers they do not belong to are ignored, without saying so. That also
    // bounds the work, however long the list is.
    let mut mine = guilds_of(&app, me.id()).await?;
    mine.retain(|g| input.guild_ids.contains(g));
    let guild_ids = store::live_guilds(&mut app.redis(), me.id(), &mine)
        .await
        .map_err(ApiError::unavailable)?;
    Ok(axum::Json(GuildIds { guild_ids }))
}

fn check_amount(ids: &[Uuid]) -> ApiResult<()> {
    match ids.len() {
        0 => Err(ApiError::bad_request(
            "invalid_body",
            "userIds array is required",
        )),
        1..=MAX_IDS => Ok(()),
        _ => Err(ApiError::bad_request(
            "too_many",
            "max 100 users per request",
        )),
    }
}

async fn guilds_of(app: &App, user: Uuid) -> ApiResult<Vec<Uuid>> {
    sqlx::query_scalar("SELECT guild_id FROM guild_members WHERE user_id = $1")
        .bind(user)
        .fetch_all(&app.db)
        .await
        .map_err(ApiError::unavailable)
}

/// The change is already saved: failing to announce it must not undo it.
async fn announce(app: &App, user: Uuid, status: Status, guilds: &[Uuid]) {
    let event = Event::Presence {
        user_id: user,
        status: status.seen_by_others().as_str(),
    };
    if let Err(e) = nexe_events::to_guilds(&mut app.redis(), guilds, &event).await {
        tracing::warn!("presence event not sent: {e}");
    }
}
