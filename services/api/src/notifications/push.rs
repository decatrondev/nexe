//! Browser push: encrypted for the browser (RFC 8291) and signed with our
//! VAPID key (RFC 8292).

use super::store;
use anyhow::{anyhow, Context};
use axum::http::{header, Request, StatusCode, Uri};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD as B64, Engine};
use chrono::Utc;
use futures_util::StreamExt;
use nexe_events::Notification;
use nexe_http::outbound::Outbound;
use p256::ecdsa::{signature::Signer, Signature, SigningKey};
use serde::Deserialize;
use serde_json::json;
use sqlx::PgPool;

/// We send requests to the address the browser gives us, so only those of the
/// companies that run push for browsers are accepted.
const SERVICES: [&str; 4] = [
    "fcm.googleapis.com",
    "push.services.mozilla.com",
    "notify.windows.com",
    "push.apple.com",
];
const AT_ONCE: usize = 8;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Subscription {
    pub endpoint: String,
    pub p256dh: String,
    pub auth: String,
}

impl Subscription {
    pub fn check(&self) -> Result<(), &'static str> {
        let known = self.endpoint.len() <= 2048
            && self.endpoint.parse::<Uri>().is_ok_and(|uri| {
                uri.scheme_str() == Some("https")
                    && uri.port().is_none()
                    && uri.authority().is_some_and(|a| !a.as_str().contains('@'))
                    && uri.host().is_some_and(|host| {
                        SERVICES.iter().any(|s| {
                            host.strip_suffix(s)
                                .is_some_and(|rest| rest.is_empty() || rest.ends_with('.'))
                        })
                    })
            });
        if !known {
            return Err("the endpoint is not a known push service");
        }
        self.keys()
            .map(drop)
            .map_err(|_| "the subscription keys are not valid")
    }

    fn keys(&self) -> anyhow::Result<(web_push_native::p256::PublicKey, web_push_native::Auth)> {
        let decode = |s: &str| B64.decode(s.trim_end_matches('='));
        let key = web_push_native::p256::PublicKey::from_sec1_bytes(&decode(&self.p256dh)?)
            .map_err(|_| anyhow!("invalid p256dh"))?;
        let auth = decode(&self.auth)?
            .try_into()
            .map_err(|_| anyhow!("invalid auth"))?;
        Ok((key, auth))
    }
}

pub struct Push {
    key: SigningKey,
    public: String,
    contact: String,
    http: Outbound,
}

impl Push {
    /// `private` is the VAPID private key in base64url; the public one comes
    /// from it, so they can never mismatch.
    pub fn new(private: &str, contact: &str, http: Outbound) -> anyhow::Result<Self> {
        let bytes = B64
            .decode(private.trim_end_matches('='))
            .context("not base64url")?;
        let key = SigningKey::from_slice(&bytes).map_err(|_| anyhow!("not a P-256 key"))?;
        let public = B64.encode(key.verifying_key().to_sec1_point(false));
        Ok(Self {
            key,
            public,
            contact: contact.to_owned(),
            http,
        })
    }

    pub fn public_key(&self) -> &str {
        &self.public
    }

    fn authorization(&self, endpoint: &Uri) -> anyhow::Result<String> {
        let (scheme, host) = endpoint
            .scheme_str()
            .zip(endpoint.authority())
            .context("incomplete endpoint")?;
        let claims = json!({
            "aud": format!("{scheme}://{host}"),
            "exp": Utc::now().timestamp() + 12 * 60 * 60,
            "sub": self.contact,
        });
        let signed = format!(
            "{}.{}",
            B64.encode(r#"{"typ":"JWT","alg":"ES256"}"#),
            B64.encode(claims.to_string())
        );
        let signature: Signature = self.key.sign(signed.as_bytes());
        let signature = B64.encode(signature.to_bytes());
        Ok(format!("vapid t={signed}.{signature}, k={}", self.public))
    }

    async fn send(&self, to: &Subscription, payload: &str) -> anyhow::Result<StatusCode> {
        let endpoint: Uri = to.endpoint.parse()?;
        let (key, auth) = to.keys()?;
        let body = web_push_native::encrypt(payload.as_bytes().to_vec(), &key, &auth)
            .map_err(|e| anyhow!("{e}"))?;
        let req = Request::post(&endpoint)
            .header("TTL", "60")
            .header(header::CONTENT_ENCODING, "aes128gcm")
            .header(header::CONTENT_TYPE, "application/octet-stream")
            .header(header::AUTHORIZATION, self.authorization(&endpoint)?)
            .body(body)?;
        self.http.send(req).await
    }

    /// Sends to every browser of the people notified, and forgets the ones
    /// that no longer exist.
    pub async fn deliver(&self, db: &PgPool, list: &[Notification]) -> anyhow::Result<()> {
        let users: Vec<_> = list.iter().map(|n| n.user_id).collect();
        let targets = store::subscriptions(db, &users).await?;
        futures_util::stream::iter(targets)
            .for_each_concurrent(AT_ONCE, |(user, to)| async move {
                let Some(n) = list.iter().find(|n| n.user_id == user) else {
                    return;
                };
                let payload = json!({
                    "title": title(&n.kind),
                    "body": n.content,
                    "tag": format!("notif-{}", n.id),
                });
                match self.send(&to, &payload.to_string()).await {
                    Ok(StatusCode::GONE | StatusCode::NOT_FOUND) => {
                        if let Err(e) = store::forget(db, &to.endpoint).await {
                            tracing::warn!("expired push subscription not removed: {e}");
                        }
                    }
                    Ok(status) if status.is_success() => {}
                    Ok(status) => tracing::warn!(%user, %status, "push rejected"),
                    Err(e) => tracing::warn!(%user, "push not sent: {e:#}"),
                }
            })
            .await;
        Ok(())
    }
}

fn title(kind: &str) -> &'static str {
    match kind {
        "mention" => "You were mentioned",
        "reply" => "New reply",
        "everyone" => "@everyone",
        _ => "New notification",
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    const P256DH: &str =
        "BLn9b-VR0ca83knDNZ32dCHGyjJp-1riX9ZTN40MqV8K_LpQmLqxC_DoHvqvFXO_nGdAB4W9dogZb_sM-uV4JbY";

    fn sub(endpoint: &str) -> Subscription {
        Subscription {
            endpoint: endpoint.into(),
            p256dh: P256DH.into(),
            auth: "_ordMnz7uTCmrpBTeUV4Bw".into(),
        }
    }

    #[test]
    fn only_known_push_services() {
        for ok in [
            "https://fcm.googleapis.com/fcm/send/x",
            "https://updates.push.services.mozilla.com/wpush/v2/x",
            "https://web.push.apple.com/x",
            "https://db5p.notify.windows.com/w/?token=x",
        ] {
            assert_eq!(sub(ok).check(), Ok(()), "{ok}");
        }
        for bad in [
            "http://fcm.googleapis.com/x",
            "https://127.0.0.1/x",
            "https://fcm.googleapis.com:6379/x",
            "https://evilfcm.googleapis.com.example/x",
            "https://evil-push.apple.com/x",
            "https://fcm.googleapis.com@10.0.0.1/x",
            "localhost",
            "",
        ] {
            assert!(sub(bad).check().is_err(), "{bad}");
        }
        let mut s = sub("https://web.push.apple.com/x");
        s.auth = "corta".into();
        assert!(s.check().is_err());
    }

    #[test]
    fn signs_as_the_standard_says() {
        use p256::ecdsa::signature::Verifier;
        let push = Push::new(
            "RS0WdYWWo1HajXg3NZR1olzCf31i-ZBGDkFyCs7j1jw",
            "mailto:a@example.com",
            Outbound::new().unwrap(),
        )
        .unwrap();
        let uri = "https://web.push.apple.com/x?y=1".parse().unwrap();
        let value = push.authorization(&uri).unwrap();
        let token = value
            .strip_prefix("vapid t=")
            .and_then(|v| v.split_once(", k="))
            .unwrap()
            .0;
        let (signed, signature) = token.rsplit_once('.').unwrap();
        let signature = Signature::from_slice(&B64.decode(signature).unwrap()).unwrap();
        push.key
            .verifying_key()
            .verify(signed.as_bytes(), &signature)
            .unwrap();
        let claims = B64.decode(signed.split_once('.').unwrap().1).unwrap();
        let claims: serde_json::Value = serde_json::from_slice(&claims).unwrap();
        assert_eq!(claims["aud"], "https://web.push.apple.com");
    }
}
