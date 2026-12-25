use redis::{aio::ConnectionManager, Script};
use std::{net::IpAddr, time::Duration};

/// At most `max` requests per client address in each `window`.
#[derive(Debug, Clone, Copy)]
pub struct RateLimit {
    pub max: u32,
    pub window: Duration,
}

impl RateLimit {
    pub const fn per_minute(max: u32) -> Self {
        Self {
            max,
            window: Duration::from_secs(60),
        }
    }
    pub const fn per_hour(max: u32) -> Self {
        Self {
            max,
            window: Duration::from_secs(3600),
        }
    }

    /// Returns `Some(seconds to wait)` when the limit is exceeded.
    pub(crate) async fn check(
        &self,
        redis: &mut ConnectionManager,
        route: &str,
        ip: IpAddr,
    ) -> redis::RedisResult<Option<u64>> {
        // One script, so a counter can never be left without an expiry.
        let script = Script::new(
            "local n = redis.call('INCR', KEYS[1])
             if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
             return {n, redis.call('TTL', KEYS[1])}",
        );
        let (count, ttl): (u64, i64) = script
            .key(format!("nexe:ratelimit:api:{route}:{ip}"))
            .arg(self.window.as_secs())
            .invoke_async(redis)
            .await?;
        Ok((count > u64::from(self.max)).then(|| ttl.max(1).unsigned_abs()))
    }
}
