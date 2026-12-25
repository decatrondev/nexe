use crate::{client, ApiError, RateLimit};
use axum::{
    extract::{MatchedPath, Request, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    middleware::{from_fn_with_state, Next},
    response::{IntoResponse, Response},
    routing::MethodRouter,
    Router,
};
use nexe_auth::{Actor, Session, TokenVerifier};
use redis::{aio::ConnectionManager, AsyncCommands};
use std::{net::IpAddr, sync::Arc};

/// Who may call a route.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Access {
    /// Anyone. Always declare a rate limit when it does real work.
    Public,
    /// A person with a valid session.
    User,
    /// A bot application.
    Bot,
    /// Another process of this machine; answers 404 to everybody else.
    Internal,
}

/// What the access checks need. Shared by all routes.
pub struct Guard {
    pub tokens: TokenVerifier,
    pub redis: ConnectionManager,
}

impl Guard {
    async fn session(&self, headers: &HeaderMap) -> Result<Session, ApiError> {
        let value = headers
            .get(header::AUTHORIZATION)
            .ok_or_else(|| ApiError::unauthorized("missing authorization header"))?;
        let token = value
            .to_str()
            .ok()
            .and_then(|v| v.split_once(' '))
            .filter(|(scheme, _)| scheme.eq_ignore_ascii_case("bearer"))
            .map(|(_, token)| token)
            .ok_or_else(|| ApiError::unauthorized("invalid authorization format"))?;
        let session = self
            .tokens
            .verify(token)
            .map_err(|_| ApiError::unauthorized("invalid or expired token"))?;

        // If Redis does not answer we cannot tell whether the session was
        // closed, so the request is refused instead of let through.
        let revoked: bool = self
            .redis
            .clone()
            .exists(format!("nexe:jwt_blacklist:{}", session.token_id()))
            .await
            .map_err(ApiError::unavailable)?;
        if revoked {
            return Err(ApiError::unauthorized("token has been revoked"));
        }
        Ok(session)
    }
}

/// Route table where every entry states its access. There is no way to add a
/// route without it.
pub struct Routes<S> {
    router: Router<S>,
    guard: Arc<Guard>,
}

#[derive(Clone)]
struct Rule {
    guard: Arc<Guard>,
    access: Access,
    limit: Option<RateLimit>,
}

impl<S: Clone + Send + Sync + 'static> Routes<S> {
    pub fn new(guard: Arc<Guard>) -> Self {
        Self {
            router: Router::new(),
            guard,
        }
    }

    pub fn route(self, path: &str, access: Access, methods: MethodRouter<S>) -> Self {
        self.add(path, access, None, methods)
    }

    pub fn limited(
        self,
        path: &str,
        access: Access,
        limit: RateLimit,
        methods: MethodRouter<S>,
    ) -> Self {
        self.add(path, access, Some(limit), methods)
    }

    fn add(
        mut self,
        path: &str,
        access: Access,
        limit: Option<RateLimit>,
        methods: MethodRouter<S>,
    ) -> Self {
        let rule = Rule {
            guard: self.guard.clone(),
            access,
            limit,
        };
        self.router = self
            .router
            .route(path, methods.route_layer(from_fn_with_state(rule, enforce)));
        self
    }

    pub fn into_router(self) -> Router<S> {
        self.router
    }
}

async fn enforce(State(rule): State<Rule>, mut req: Request, next: Next) -> Response {
    if let Some(limit) = rule.limit {
        let ip = client::client_ip(req.headers(), req.extensions());
        let path = req
            .extensions()
            .get::<MatchedPath>()
            .map_or("", |p| p.as_str());
        let route = format!("{} {path}", req.method());
        if let Some(response) = over_limit(&rule.guard, limit, &route, ip).await {
            return response;
        }
    }
    match rule.access {
        Access::Public => {}
        Access::Internal => {
            if !client::is_direct_local(req.headers(), req.extensions()) {
                return ApiError::not_found().into_response();
            }
        }
        Access::User | Access::Bot => {
            let headers = req.headers();
            let session = match rule.guard.session(headers).await {
                Ok(s) => s,
                Err(e) => return e.into_response(),
            };
            let wanted = if rule.access == Access::Bot {
                Actor::Bot
            } else {
                Actor::User
            };
            if session.actor() != wanted {
                return ApiError::forbidden().into_response();
            }
            req.extensions_mut().insert(session);
        }
    }
    next.run(req).await
}

async fn over_limit(
    guard: &Guard,
    limit: RateLimit,
    route: &str,
    ip: Option<IpAddr>,
) -> Option<Response> {
    let Some(ip) = ip else {
        return Some(ApiError::bad_request("invalid_client", "unknown client").into_response());
    };
    match limit.check(&mut guard.redis.clone(), route, ip).await {
        Ok(None) => None,
        Ok(Some(wait)) => {
            let mut res = ApiError::new(
                StatusCode::TOO_MANY_REQUESTS,
                "rate_limited",
                "too many requests",
            )
            .into_response();
            res.headers_mut()
                .insert(header::RETRY_AFTER, HeaderValue::from(wait));
            Some(res)
        }
        // A limiter outage must not take the API down; sessions still fail closed.
        Err(e) => {
            tracing::warn!("rate limit skipped: {e}");
            None
        }
    }
}
