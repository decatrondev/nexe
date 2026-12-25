//! Forwards what has not been migrated yet to the Go gateway, unchanged.

use crate::{client, ApiError};
use axum::{
    body::Body,
    extract::Request,
    http::{header, uri::PathAndQuery, HeaderMap, HeaderName, HeaderValue, StatusCode, Uri},
    response::{IntoResponse, Response},
};
use hyper_util::{
    client::legacy::{connect::HttpConnector, Client},
    rt::TokioExecutor,
};
use std::time::Duration;

const HOP_BY_HOP: [HeaderName; 7] = [
    header::CONNECTION,
    header::PROXY_AUTHENTICATE,
    header::PROXY_AUTHORIZATION,
    header::TE,
    header::TRAILER,
    header::TRANSFER_ENCODING,
    header::UPGRADE,
];

#[derive(Clone)]
pub struct Legacy {
    base: Uri,
    client: Client<HttpConnector, Body>,
}

impl Legacy {
    /// `base` is the address of the Go gateway, such as `http://127.0.0.1:8090`.
    pub fn new(base: Uri) -> Self {
        let mut connector = HttpConnector::new();
        connector.set_connect_timeout(Some(Duration::from_secs(3)));
        connector.set_nodelay(true);
        let client = Client::builder(TokioExecutor::new())
            .pool_idle_timeout(Duration::from_secs(30))
            .build(connector);
        Self { base, client }
    }

    pub async fn forward(&self, mut req: Request) -> Response {
        if is_private(req.uri().path()) {
            return ApiError::not_found().into_response();
        }
        let ip = client::client_ip(req.headers(), req.extensions());
        let Some(uri) = self.target(req.uri()) else {
            return ApiError::bad_request("invalid_path", "invalid address").into_response();
        };
        *req.uri_mut() = uri;
        *req.version_mut() = axum::http::Version::HTTP_11;

        let headers = req.headers_mut();
        strip_hop_by_hop(headers);
        strip_matching(headers, |h| {
            h.starts_with("x-user") || h.starts_with("x-tier-")
        });
        // Always present, so Go never takes a forwarded request for an internal one.
        match ip.and_then(|ip| HeaderValue::from_str(&ip.to_string()).ok()) {
            Some(ip) => headers.insert("x-real-ip", ip),
            None => {
                return ApiError::bad_request("invalid_client", "unknown client").into_response()
            }
        };

        match self.client.request(req).await {
            Ok(res) => {
                let mut res = res.map(Body::new);
                strip_hop_by_hop(res.headers_mut());
                // CORS is decided here, for both backends.
                strip_matching(res.headers_mut(), |h| h.starts_with("access-control-"));
                res
            }
            Err(e) => ApiError::new(
                StatusCode::BAD_GATEWAY,
                "proxy_error",
                "service unavailable",
            )
            .with_cause(e)
            .into_response(),
        }
    }

    fn target(&self, uri: &Uri) -> Option<Uri> {
        let mut parts = self.base.clone().into_parts();
        parts.path_and_query = Some(
            uri.path_and_query()
                .cloned()
                .unwrap_or(PathAndQuery::from_static("/")),
        );
        Uri::from_parts(parts).ok()
    }
}

/// Routes meant for other services or for Prometheus. Compared after decoding
/// `%xx`, because that is how Go matches them.
fn is_private(path: &str) -> bool {
    let decoded = percent_decode(path);
    let first = decoded
        .split(|b| *b == b'/')
        .find(|s| !s.is_empty() && *s != b"." && *s != b"..");
    // Any relative segment is suspicious enough to refuse.
    let relative = decoded
        .split(|b| *b == b'/')
        .any(|s| s == b"." || s == b"..");
    relative || matches!(first, Some(b"internal" | b"metrics"))
}

fn percent_decode(s: &str) -> Vec<u8> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        let hex = (b[i] == b'%')
            .then(|| {
                s.get(i + 1..i + 3)
                    .and_then(|h| u8::from_str_radix(h, 16).ok())
            })
            .flatten();
        match hex {
            Some(v) => {
                out.push(v);
                i += 3;
            }
            None => {
                out.push(b[i]);
                i += 1;
            }
        }
    }
    out
}

fn strip_hop_by_hop(headers: &mut HeaderMap) {
    // Headers named inside `Connection` are also only for this hop.
    let named: Vec<HeaderName> = headers
        .get_all(header::CONNECTION)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(','))
        .filter_map(|h| h.trim().parse().ok())
        .collect();
    for h in HOP_BY_HOP.iter().chain(&named) {
        headers.remove(h);
    }
    headers.remove("keep-alive");
}

fn strip_matching(headers: &mut HeaderMap, matches: impl Fn(&str) -> bool) {
    let found: Vec<HeaderName> = headers
        .keys()
        .filter(|h| matches(h.as_str()))
        .cloned()
        .collect();
    for h in found {
        headers.remove(h);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn private_paths() {
        for p in [
            "/internal/xp",
            "/%69nternal/xp",
            "//internal/xp",
            "/internal",
            "/metrics",
            "/x/../internal/xp",
            "/x/%2e%2e/internal/xp",
            "/./metrics",
        ] {
            assert!(is_private(p), "{p}");
        }
        for p in [
            "/",
            "/guilds/me",
            "/guilds/internal",
            "/internals",
            "/messages/1/reactions/%F0%9F%91%8D/@me",
            "/a%",
        ] {
            assert!(!is_private(p), "{p}");
        }
    }

    #[test]
    fn keeps_path_and_query_untouched() {
        let l = Uri::from_static("http://127.0.0.1:8090");
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let _g = rt.enter();
        let t = Legacy::new(l)
            .target(&"/a/%F0%9F%91%8D?q=1&x=%20".parse().unwrap())
            .unwrap();
        assert_eq!(
            t.to_string(),
            "http://127.0.0.1:8090/a/%F0%9F%91%8D?q=1&x=%20"
        );
    }

    #[test]
    fn removes_headers_named_in_connection() {
        let mut h = HeaderMap::new();
        h.insert("connection", "close, X-Secret".parse().unwrap());
        h.insert("x-secret", "1".parse().unwrap());
        h.insert("x-kept", "1".parse().unwrap());
        strip_hop_by_hop(&mut h);
        assert_eq!(h.len(), 1);
    }
}
