//! Who is on the other side of the connection.

use axum::extract::ConnectInfo;
use axum::http::{Extensions, HeaderMap};
use std::net::{IpAddr, SocketAddr};

const PROXY_HEADERS: [&str; 5] = [
    "x-real-ip",
    "x-forwarded-for",
    "x-forwarded-proto",
    "forwarded",
    "cf-connecting-ip",
];

fn peer(extensions: &Extensions) -> Option<IpAddr> {
    extensions
        .get::<ConnectInfo<SocketAddr>>()
        .map(|c| c.0.ip())
}

/// Address of the real client. `X-Real-IP` is written by nginx, so it is only
/// trusted when the connection comes from this machine.
pub fn client_ip(headers: &HeaderMap, extensions: &Extensions) -> Option<IpAddr> {
    let peer = peer(extensions)?;
    if !peer.is_loopback() {
        return Some(peer);
    }
    match headers.get("x-real-ip") {
        Some(v) => v.to_str().ok()?.trim().parse().ok(),
        None => Some(peer),
    }
}

/// True only for requests made by another process of this machine, without
/// going through nginx.
pub fn is_direct_local(headers: &HeaderMap, extensions: &Extensions) -> bool {
    peer(extensions).is_some_and(|ip| ip.is_loopback())
        && !PROXY_HEADERS.iter().any(|h| headers.contains_key(*h))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn case(peer: &str, header: Option<(&'static str, &str)>) -> (HeaderMap, Extensions) {
        let mut h = HeaderMap::new();
        if let Some((k, v)) = header {
            h.insert(k, v.parse().unwrap());
        }
        let mut e = Extensions::new();
        e.insert(ConnectInfo::<SocketAddr>(peer.parse().unwrap()));
        (h, e)
    }

    #[test]
    fn trusts_the_header_only_from_loopback() {
        let (h, e) = case("127.0.0.1:1", Some(("x-real-ip", "8.8.8.8")));
        assert_eq!(client_ip(&h, &e).unwrap().to_string(), "8.8.8.8");
        let (h, e) = case("9.9.9.9:1", Some(("x-real-ip", "127.0.0.1")));
        assert_eq!(client_ip(&h, &e).unwrap().to_string(), "9.9.9.9");
    }

    #[test]
    fn local_means_without_proxy_headers() {
        let (h, e) = case("127.0.0.1:1", None);
        assert!(is_direct_local(&h, &e));
        let (h, e) = case("127.0.0.1:1", Some(("x-real-ip", "127.0.0.1")));
        assert!(!is_direct_local(&h, &e));
        let (h, e) = case("9.9.9.9:1", None);
        assert!(!is_direct_local(&h, &e));
        assert!(!is_direct_local(&HeaderMap::new(), &Extensions::new()));
    }
}
