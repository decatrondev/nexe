//! Environment configuration. Everything is checked at startup and all the
//! problems are reported together, naming the variable but never its value.

use crate::notifications::{
    digest::{Mail, RESEND},
    push::Push,
};
use axum::http::{HeaderValue, Uri};
use nexe_auth::TokenVerifier;
use nexe_http::outbound::Outbound;
use std::net::SocketAddr;

pub struct Config {
    pub bind: SocketAddr,
    pub db_url: String,
    pub db_max_connections: u32,
    pub redis_url: String,
    pub tokens: TokenVerifier,
    /// Go gateway that answers whatever is not migrated yet.
    pub legacy_url: Uri,
    pub frontend_origin: HeaderValue,
    /// Whether this process creates the notifications.
    pub notifications_worker: bool,
    pub push: Option<Push>,
    pub mail: Option<Mail>,
}

impl Config {
    pub fn from_env() -> anyhow::Result<Self> {
        Self::read(|key| std::env::var(key).ok())
    }

    pub fn read(get: impl Fn(&str) -> Option<String>) -> anyhow::Result<Self> {
        let http = Outbound::new()?;
        let mut r = Reader {
            get,
            problems: Vec::new(),
        };
        let bind = r.optional("NEXE_API_BIND", "127.0.0.1:3037", |v| {
            let addr: SocketAddr = v.parse().map_err(|_| "must look like 127.0.0.1:3037")?;
            // nginx is the only entrance; X-Real-IP is trusted because of this.
            addr.ip()
                .is_loopback()
                .then_some(addr)
                .ok_or("must be a loopback address")
        });
        let db_url = r.required("NEXE_DB_URL", |v| {
            v.starts_with("postgres")
                .then(|| v.to_owned())
                .ok_or("must be a postgres:// address")
        });
        let db_max_connections = r.optional("NEXE_DB_MAX_CONNECTIONS", "10", |v| {
            v.parse()
                .ok()
                .filter(|n| (1..=50).contains(n))
                .ok_or("must be between 1 and 50")
        });
        let redis_url = r.required("NEXE_REDIS_URL", |v| {
            v.starts_with("redis")
                .then(|| v.to_owned())
                .ok_or("must be a redis:// address")
        });
        let tokens = r.required("NEXE_JWT_SECRET", |v| {
            TokenVerifier::new(v).map_err(|_| "must have at least 32 characters")
        });
        let legacy_url = r.optional("NEXE_LEGACY_URL", "http://127.0.0.1:8090", |v| {
            v.parse::<Uri>()
                .ok()
                .filter(|u| u.scheme_str() == Some("http") && u.host().is_some() && u.path() == "/")
                .ok_or("must look like http://127.0.0.1:8090")
        });
        let frontend_origin =
            r.optional("NEXE_FRONTEND_URL", "https://nexeapp.decatron.net", |v| {
                let v = v.trim_end_matches('/');
                (v.starts_with("https://") || v.starts_with("http://"))
                    .then(|| v.parse().ok())
                    .flatten()
                    .ok_or("must be a web address")
            });

        let notifications_worker = r.optional("NEXE_NOTIFICATIONS_WORKER", "true", |v| {
            v.parse().map_err(|_| "must be true or false")
        });
        let contact = r.optional("NEXE_VAPID_EMAIL", "mailto:nexe@decatron.net", |v| {
            v.starts_with("mailto:")
                .then(|| v.to_owned())
                .ok_or("must start with mailto:")
        });
        let push = r.maybe("NEXE_VAPID_PRIVATE_KEY", |v| {
            Push::new(v, contact.as_deref().unwrap_or(""), http.clone())
                .map_err(|_| "must be a VAPID private key in base64url")
        });
        let mail_from = r.optional("NEXE_EMAIL_FROM", "Nexe <nexe@decatron.net>", |v| {
            v.contains('@')
                .then(|| v.to_owned())
                .ok_or("must have an email address")
        });
        let mail_key = r.maybe("RESEND_API_KEY", |v| Ok(v.to_owned()));
        let app_url = frontend_origin
            .as_ref()
            .and_then(|v: &HeaderValue| v.to_str().ok())
            .unwrap_or("")
            .to_owned();
        let mail = mail_key.zip(mail_from).map(|(api_key, from)| Mail {
            api_key,
            from,
            app_url,
            endpoint: RESEND.into(),
            http,
        });

        if !r.problems.is_empty() {
            anyhow::bail!("invalid configuration:\n  {}", r.problems.join("\n  "));
        }
        match (
            bind,
            db_url,
            db_max_connections,
            redis_url,
            tokens,
            legacy_url,
            frontend_origin,
            notifications_worker,
        ) {
            (
                Some(bind),
                Some(db_url),
                Some(db_max_connections),
                Some(redis_url),
                Some(tokens),
                Some(legacy_url),
                Some(frontend_origin),
                Some(notifications_worker),
            ) => Ok(Self {
                bind,
                db_url,
                db_max_connections,
                redis_url,
                tokens,
                legacy_url,
                frontend_origin,
                notifications_worker,
                push,
                mail,
            }),
            _ => anyhow::bail!("invalid configuration"),
        }
    }
}

struct Reader<G> {
    get: G,
    problems: Vec<String>,
}

impl<G: Fn(&str) -> Option<String>> Reader<G> {
    fn required<T>(
        &mut self,
        key: &str,
        parse: impl Fn(&str) -> Result<T, &'static str>,
    ) -> Option<T> {
        match (self.get)(key).filter(|v| !v.trim().is_empty()) {
            Some(v) => self.parse(key, v.trim(), parse),
            None => {
                self.problems.push(format!("{key} is missing"));
                None
            }
        }
    }

    fn optional<T>(
        &mut self,
        key: &str,
        default: &str,
        parse: impl Fn(&str) -> Result<T, &'static str>,
    ) -> Option<T> {
        let v = (self.get)(key).filter(|v| !v.trim().is_empty());
        self.parse(key, v.as_deref().unwrap_or(default).trim(), parse)
    }

    /// `None` when it is not set: that feature is off.
    fn maybe<T>(
        &mut self,
        key: &str,
        parse: impl Fn(&str) -> Result<T, &'static str>,
    ) -> Option<T> {
        let v = (self.get)(key).filter(|v| !v.trim().is_empty())?;
        self.parse(key, v.trim(), parse)
    }

    fn parse<T>(
        &mut self,
        key: &str,
        value: &str,
        parse: impl Fn(&str) -> Result<T, &'static str>,
    ) -> Option<T> {
        parse(value)
            .map_err(|why| self.problems.push(format!("{key} {why}")))
            .ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(vars: &[(&str, &str)]) -> anyhow::Result<Config> {
        Config::read(|k| {
            vars.iter()
                .find(|(n, _)| *n == k)
                .map(|(_, v)| (*v).to_owned())
        })
    }

    const OK: [(&str, &str); 3] = [
        ("NEXE_DB_URL", "postgres://u:p@localhost/db"),
        ("NEXE_REDIS_URL", "redis://localhost/3"),
        ("NEXE_JWT_SECRET", "0123456789abcdef0123456789abcdef"),
    ];

    #[test]
    fn defaults_are_enough_with_the_required_ones() {
        let c = read(&OK).unwrap();
        assert_eq!(c.bind.to_string(), "127.0.0.1:3037");
        assert_eq!(c.db_max_connections, 10);
        assert!(c.notifications_worker && c.push.is_none() && c.mail.is_none());
    }

    #[test]
    fn reports_every_problem_without_leaking_values() {
        let e = read(&[
            ("NEXE_JWT_SECRET", "tiny-secret"),
            ("NEXE_API_BIND", "0.0.0.0:3037"),
            ("NEXE_LEGACY_URL", "127.0.0.1"),
            ("NEXE_VAPID_PRIVATE_KEY", "tiny-secret"),
            ("NEXE_NOTIFICATIONS_WORKER", "si"),
        ])
        .err()
        .unwrap()
        .to_string();
        for key in [
            "NEXE_DB_URL",
            "NEXE_REDIS_URL",
            "NEXE_JWT_SECRET",
            "NEXE_API_BIND",
            "NEXE_LEGACY_URL",
            "NEXE_VAPID_PRIVATE_KEY",
            "NEXE_NOTIFICATIONS_WORKER",
        ] {
            assert!(e.contains(key), "{key} not in {e}");
        }
        assert!(!e.contains("tiny-secret"));
    }
}
