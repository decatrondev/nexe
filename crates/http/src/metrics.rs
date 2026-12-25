use axum::{
    extract::{MatchedPath, Request},
    middleware::Next,
    response::Response,
};
use metrics::{counter, gauge, histogram};
use metrics_exporter_prometheus::{BuildError, Matcher, PrometheusBuilder, PrometheusHandle};
use std::time::Instant;

const DURATION: &str = "nexe_http_request_duration_seconds";
const BUCKETS: [f64; 10] = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0];

/// Installs the global recorder. Metric names match the Go services, so the
/// existing dashboards keep working.
pub fn install() -> Result<PrometheusHandle, BuildError> {
    PrometheusBuilder::new()
        .set_buckets_for_metric(Matcher::Full(DURATION.into()), &BUCKETS)?
        .install_recorder()
}

/// Lowers the gauge even when the client leaves before the response.
struct Active;
impl Active {
    fn start() -> Self {
        gauge!("nexe_http_active_requests").increment(1.0);
        Self
    }
}
impl Drop for Active {
    fn drop(&mut self) {
        gauge!("nexe_http_active_requests").decrement(1.0);
    }
}

pub async fn track(req: Request, next: Next) -> Response {
    let _active = Active::start();
    let start = Instant::now();
    let method = match req.method().as_str() {
        m @ ("GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "OPTIONS" | "HEAD") => m.to_owned(),
        _ => "OTHER".to_owned(),
    };
    // Route pattern, never the raw address. Whatever is still answered by Go
    // is grouped under one label.
    let path = req
        .extensions()
        .get::<MatchedPath>()
        .map_or_else(|| "legacy".to_owned(), |p| p.as_str().to_owned());

    let res = next.run(req).await;

    let status = res.status().as_u16().to_string();
    histogram!(DURATION, "method" => method.clone(), "path" => path.clone())
        .record(start.elapsed().as_secs_f64());
    counter!("nexe_http_requests_total", "method" => method, "path" => path, "status" => status)
        .increment(1);
    res
}
