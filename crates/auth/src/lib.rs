//! Reads and verifies the access tokens issued by the Go gateway. Both backends
//! share the same secret and claims while the migration lasts.

use jsonwebtoken::{decode, Algorithm, DecodingKey, Validation};
use serde::Deserialize;
use uuid::Uuid;

/// Shortest signing secret the service accepts at startup.
pub const MIN_SECRET_LEN: usize = 32;

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum TokenError {
    #[error("the token is invalid or has expired")]
    Invalid,
}

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
#[error("the signing secret must have at least {MIN_SECRET_LEN} characters")]
pub struct WeakSecret;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Actor {
    User,
    /// A bot application, authenticated with `client_credentials`.
    Bot,
}

/// Verified identity behind a request. It can only be built from a valid token.
#[derive(Debug, Clone)]
pub struct Session {
    actor: Actor,
    id: Uuid,
    username: String,
    token_id: Uuid,
}

impl Session {
    pub fn actor(&self) -> Actor {
        self.actor
    }
    /// User id, or application id when the actor is a bot.
    pub fn id(&self) -> Uuid {
        self.id
    }
    pub fn username(&self) -> &str {
        &self.username
    }
    /// Identifies this token in the revocation list.
    pub fn token_id(&self) -> Uuid {
        self.token_id
    }
}

#[derive(Deserialize)]
struct Claims {
    sub: Uuid,
    jti: Uuid,
    username: String,
    #[serde(default)]
    tier: String,
}

pub struct TokenVerifier {
    key: DecodingKey,
    validation: Validation,
}

impl TokenVerifier {
    pub fn new(secret: &str) -> Result<Self, WeakSecret> {
        if secret.len() < MIN_SECRET_LEN {
            return Err(WeakSecret);
        }
        let mut validation = Validation::new(Algorithm::HS256);
        validation.leeway = 0;
        validation.set_required_spec_claims(&["exp", "sub"]);
        Ok(Self {
            key: DecodingKey::from_secret(secret.as_bytes()),
            validation,
        })
    }

    pub fn verify(&self, token: &str) -> Result<Session, TokenError> {
        let claims = decode::<Claims>(token, &self.key, &self.validation)
            .map_err(|_| TokenError::Invalid)?
            .claims;
        let actor = if claims.tier == "bot" {
            Actor::Bot
        } else {
            Actor::User
        };
        Ok(Session {
            actor,
            id: claims.sub,
            username: claims.username,
            token_id: claims.jti,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use jsonwebtoken::{encode, get_current_timestamp, EncodingKey, Header};
    use serde::Serialize;

    const SECRET: &str = "0123456789abcdef0123456789abcdef";

    #[derive(Serialize)]
    struct Out<'a> {
        sub: String,
        jti: String,
        username: &'a str,
        email: &'a str,
        tier: &'a str,
        exp: u64,
    }

    fn token(alg: Algorithm, secret: &str, sub: &str, tier: &str, exp: u64) -> String {
        let claims = Out {
            sub: sub.into(),
            jti: Uuid::new_v4().to_string(),
            username: "ana",
            email: "",
            tier,
            exp,
        };
        encode(
            &Header::new(alg),
            &claims,
            &EncodingKey::from_secret(secret.as_bytes()),
        )
        .unwrap()
    }

    fn future() -> u64 {
        get_current_timestamp() + 60
    }

    #[test]
    fn accepts_a_valid_user_token() {
        let id = Uuid::new_v4();
        let t = token(Algorithm::HS256, SECRET, &id.to_string(), "free", future());
        let s = TokenVerifier::new(SECRET).unwrap().verify(&t).unwrap();
        assert_eq!((s.id(), s.actor(), s.username()), (id, Actor::User, "ana"));
    }

    #[test]
    fn tells_bots_apart() {
        let t = token(
            Algorithm::HS256,
            SECRET,
            &Uuid::new_v4().to_string(),
            "bot",
            future(),
        );
        assert_eq!(
            TokenVerifier::new(SECRET)
                .unwrap()
                .verify(&t)
                .unwrap()
                .actor(),
            Actor::Bot
        );
    }

    #[test]
    fn rejects_bad_tokens() {
        let id = Uuid::new_v4().to_string();
        let v = TokenVerifier::new(SECRET).unwrap();
        let other = "ffffffffffffffffffffffffffffffff";
        for bad in [
            token(
                Algorithm::HS256,
                SECRET,
                &id,
                "free",
                get_current_timestamp() - 1,
            ),
            token(Algorithm::HS256, other, &id, "free", future()),
            token(Algorithm::HS512, SECRET, &id, "free", future()),
            token(Algorithm::HS256, SECRET, "bridge-bot", "free", future()),
            // alg: none
            "eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.".into(),
            String::new(),
        ] {
            assert_eq!(v.verify(&bad).err(), Some(TokenError::Invalid));
        }
    }

    #[test]
    fn rejects_short_secrets() {
        assert!(TokenVerifier::new("short").is_err());
    }
}
