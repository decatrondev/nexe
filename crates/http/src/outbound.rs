//! Requests to other servers. It never follows redirects, so checking the
//! address before asking is enough.

use bytes::Bytes;
use http::{Request, StatusCode};
use http_body_util::Full;
use hyper_util::{
    client::legacy::{connect::HttpConnector, Client},
    rt::TokioExecutor,
};
use std::time::Duration;

const TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Clone)]
pub struct Outbound(Client<hyper_rustls::HttpsConnector<HttpConnector>, Full<Bytes>>);

impl Outbound {
    pub fn new() -> anyhow::Result<Self> {
        // Deprecated only for lacking post-quantum key exchange; it is already
        // built in for the sessions and needs no C toolchain.
        #[allow(deprecated)]
        let provider = rustls::crypto::ring::default_provider();
        let https = hyper_rustls::HttpsConnectorBuilder::new()
            .with_provider_and_webpki_roots(provider)?
            .https_or_http()
            .enable_http1()
            .build();
        Ok(Self(Client::builder(TokioExecutor::new()).build(https)))
    }

    /// Only the status: what these servers answer is of no use here.
    pub async fn send(&self, req: Request<impl Into<Bytes>>) -> anyhow::Result<StatusCode> {
        let req = req.map(|body| Full::new(body.into()));
        Ok(tokio::time::timeout(TIMEOUT, self.0.request(req))
            .await??
            .status())
    }
}
