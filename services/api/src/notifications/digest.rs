//! Summary by email of what somebody has not read. Nothing sends it on its
//! own: `infra/scripts/send-digest.sh` asks for it.

use axum::http::{header, Request};
use nexe_http::outbound::Outbound;
use serde_json::json;
use uuid::Uuid;

#[derive(sqlx::FromRow)]
pub struct Pending {
    pub user_id: Uuid,
    pub email: String,
    pub username: String,
    pub unread: i64,
}

pub struct Mail {
    pub api_key: String,
    pub from: String,
    pub app_url: String,
    pub endpoint: String,
    pub http: Outbound,
}

pub const RESEND: &str = "https://api.resend.com/emails";

pub async fn send_all(mail: &Mail, people: &[Pending]) -> usize {
    let mut sent = 0;
    for p in people {
        match mail.send(p).await {
            Ok(()) => sent += 1,
            Err(e) => tracing::error!(user = %p.user_id, "summary not sent: {e:#}"),
        }
    }
    sent
}

impl Mail {
    async fn send(&self, p: &Pending) -> anyhow::Result<()> {
        let body = json!({
            "from": self.from,
            "to": [p.email],
            "subject": format!("Nexe: {} notificaciones sin leer · unread notifications", p.unread),
            "html": html(p, &self.app_url),
        });
        let req = Request::post(&self.endpoint)
            .header(header::AUTHORIZATION, format!("Bearer {}", self.api_key))
            .header(header::CONTENT_TYPE, "application/json")
            .body(body.to_string())?;
        let status = self.http.send(req).await?;
        anyhow::ensure!(status.is_success(), "the email service answered {status}");
        Ok(())
    }
}

/// Both languages: we do not know which one each person uses.
fn html(p: &Pending, app_url: &str) -> String {
    let name = escape(&p.username);
    let unread = p.unread;
    format!(
        r#"<div style="font-family:-apple-system,sans-serif;max-width:500px;margin:0 auto;padding:40px 20px;background:#0f172a;color:#cbd5e1">
<h1 style="color:#6366f1;font-size:28px">Nexe</h1>
<p>Hola, {name}: tienes <strong>{unread}</strong> notificaciones sin leer.</p>
<p>Hi, {name}: you have <strong>{unread}</strong> unread notifications.</p>
<p style="text-align:center;margin:32px 0"><a href="{app_url}" style="background:#6366f1;color:#fff;padding:12px 32px;border-radius:8px;text-decoration:none">Abrir Nexe · Open Nexe</a></p>
</div>"#
    )
}

fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}
