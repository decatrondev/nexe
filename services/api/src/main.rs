use anyhow::Context;
use nexe_api::{config::Config, notifications::worker::Worker, router, App};
use nexe_http::{metrics, proxy::Legacy, Guard};
use redis::aio::{ConnectionManager, ConnectionManagerConfig};
use sqlx::postgres::PgPoolOptions;
use std::{net::SocketAddr, sync::Arc, time::Duration};
use tokio::signal::unix::{signal, SignalKind};
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    // Only for running it by hand; systemd passes the variables itself.
    let _ = dotenvy::dotenv();
    tracing_subscriber::fmt()
        .json()
        .flatten_event(true)
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    let config = Config::from_env()?;

    let db = PgPoolOptions::new()
        .max_connections(config.db_max_connections)
        .acquire_timeout(Duration::from_secs(5))
        .connect(&config.db_url)
        .await
        .context("could not connect to PostgreSQL")?;
    let redis_client =
        redis::Client::open(config.redis_url.as_str()).context("NEXE_REDIS_URL is not valid")?;
    let redis = ConnectionManager::new_with_config(
        redis_client.clone(),
        ConnectionManagerConfig::new()
            .set_connection_timeout(Some(Duration::from_secs(3)))
            .set_response_timeout(Some(Duration::from_secs(2))),
    )
    .await
    .context("could not connect to Redis")?;

    let recorder = metrics::install()?;
    let push = config.push.map(Arc::new);
    if config.notifications_worker {
        let worker = Worker {
            db: db.clone(),
            redis: redis.clone(),
            push: push.clone(),
        };
        tokio::spawn(worker.run(redis_client));
    }
    let app = App {
        db: db.clone(),
        guard: Arc::new(Guard {
            tokens: config.tokens,
            redis,
        }),
        legacy: Legacy::new(config.legacy_url),
        push,
        mail: config.mail.map(Arc::new),
    };
    let service = router(
        app,
        config.frontend_origin,
        Arc::new(move || recorder.render()),
    );

    let listener = tokio::net::TcpListener::bind(config.bind).await?;
    tracing::info!(addr = %config.bind, version = env!("CARGO_PKG_VERSION"), "nexe-api started");
    axum::serve(
        listener,
        service.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(stop_signal()?)
    .await?;
    db.close().await;
    tracing::info!("nexe-api stopped");
    Ok(())
}

fn stop_signal() -> anyhow::Result<impl std::future::Future<Output = ()>> {
    let mut term = signal(SignalKind::terminate())?;
    let mut int = signal(SignalKind::interrupt())?;
    Ok(async move {
        tokio::select! { _ = term.recv() => {}, _ = int.recv() => {} }
    })
}
