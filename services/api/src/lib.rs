//! `nexe-api`: public API of Nexe. It answers the routes already migrated to
//! Rust and forwards everything else to the Go gateway.

pub mod config;
mod health;
pub mod notifications;
mod presence;

use axum::{
    extract::{DefaultBodyLimit, Request, State},
    http::{header, HeaderValue, Method},
    middleware::from_fn,
    response::{IntoResponse, Response},
    routing::get,
    Router,
};
use nexe_http::{metrics, proxy::Legacy, Access, ApiError, Guard, Routes};
use std::{any::Any, sync::Arc, time::Duration};
use tower_http::{catch_panic::CatchPanicLayer, cors::CorsLayer};

/// Largest JSON body accepted. Uploads declare their own limit.
const MAX_BODY: usize = 64 * 1024;

#[derive(Clone)]
pub struct App {
    pub db: sqlx::PgPool,
    pub guard: Arc<Guard>,
    pub legacy: Legacy,
    /// `None` when they are not configured.
    pub push: Option<Arc<notifications::push::Push>>,
    pub mail: Option<Arc<notifications::digest::Mail>>,
}

pub fn router(app: App, frontend_origin: HeaderValue, render_metrics: MetricsText) -> Router {
    let routes = Routes::new(app.guard.clone())
        .route("/health", Access::Public, get(health::live))
        .route("/health/ready", Access::Internal, get(health::ready))
        .route(
            "/metrics",
            Access::Internal,
            get(move || async move { render_metrics() }),
        );
    notifications::routes(presence::routes(routes))
        .into_router()
        .fallback(to_legacy)
        .method_not_allowed_fallback(to_legacy)
        .layer(DefaultBodyLimit::max(MAX_BODY))
        .layer(CatchPanicLayer::custom(on_panic))
        .layer(from_fn(metrics::track))
        .layer(cors(frontend_origin))
        .with_state(app)
}

pub type MetricsText = Arc<dyn Fn() -> String + Send + Sync>;

impl App {
    pub(crate) fn redis(&self) -> redis::aio::ConnectionManager {
        self.guard.redis.clone()
    }
}

async fn to_legacy(State(app): State<App>, req: Request) -> Response {
    app.legacy.forward(req).await
}

fn on_panic(cause: Box<dyn Any + Send>) -> Response {
    let text = cause
        .downcast_ref::<String>()
        .map(String::as_str)
        .or_else(|| cause.downcast_ref::<&str>().copied())
        .unwrap_or("unknown panic");
    ApiError::internal(anyhow::anyhow!("panic: {text}")).into_response()
}

fn cors(frontend_origin: HeaderValue) -> CorsLayer {
    let origins = [
        frontend_origin,
        HeaderValue::from_static("http://localhost:1420"),
        HeaderValue::from_static("http://localhost:3013"),
        HeaderValue::from_static("https://tauri.localhost"),
        HeaderValue::from_static("http://tauri.localhost"),
        HeaderValue::from_static("tauri://localhost"),
        HeaderValue::from_static("https://statusnexe.decatron.net"),
        // WebKitGTK sends "null" in the Linux app.
        HeaderValue::from_static("null"),
    ];
    CorsLayer::new()
        .allow_origin(origins)
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::PATCH,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers([header::CONTENT_TYPE, header::AUTHORIZATION])
        .max_age(Duration::from_secs(86_400))
}
