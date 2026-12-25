use crate::App;
use axum::{extract::State, Json};
use nexe_http::{ApiError, ApiResult};
use serde_json::{json, Value};

/// The process is up. Does not touch anything else.
pub async fn live() -> Json<Value> {
    Json(json!({ "status": "ok", "service": "api" }))
}

/// The process can work: database and Redis answer.
pub async fn ready(State(app): State<App>) -> ApiResult<Json<Value>> {
    sqlx::query("SELECT 1")
        .execute(&app.db)
        .await
        .map_err(ApiError::unavailable)?;
    redis::cmd("PING")
        .query_async::<()>(&mut app.guard.redis.clone())
        .await
        .map_err(ApiError::unavailable)?;
    Ok(Json(json!({ "status": "ok", "service": "api" })))
}
