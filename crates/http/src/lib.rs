//! Shared HTTP building blocks. Every route goes through [`access::Routes`],
//! which forces it to declare who may call it.

pub mod access;
pub mod client;
pub mod error;
pub mod extract;
pub mod metrics;
pub mod outbound;
pub mod proxy;
pub mod rate_limit;

pub use access::{Access, Guard, Routes};
pub use error::{ApiError, ApiResult};
pub use rate_limit::RateLimit;
