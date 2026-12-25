use std::time::Duration;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Status {
    Online,
    Idle,
    Dnd,
    Invisible,
    Offline,
}

impl Status {
    pub fn parse(s: &str) -> Option<Self> {
        Some(match s {
            "online" => Self::Online,
            "idle" => Self::Idle,
            "dnd" => Self::Dnd,
            "invisible" => Self::Invisible,
            "offline" => Self::Offline,
            _ => return None,
        })
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Online => "online",
            Self::Idle => "idle",
            Self::Dnd => "dnd",
            Self::Invisible => "invisible",
            Self::Offline => "offline",
        }
    }

    /// What everybody else sees.
    pub fn seen_by_others(self) -> Self {
        match self {
            Self::Invisible => Self::Offline,
            other => other,
        }
    }

    /// Whether the choice is remembered across connections.
    pub fn is_remembered(self) -> bool {
        matches!(self, Self::Dnd | Self::Invisible)
    }
}

/// Status that corresponds to somebody who is connected. `chosen` is the
/// remembered choice; once it expires, a stored "dnd" or "invisible" is over.
pub fn while_connected(stored: Option<Status>, chosen: Option<Status>) -> Status {
    match (chosen, stored) {
        (Some(chosen), _) => chosen,
        (None, Some(Status::Idle)) => Status::Idle,
        _ => Status::Online,
    }
}

const FOREVER: Duration = Duration::from_secs(30 * 24 * 60 * 60);

/// How long a remembered status lasts. Zero minutes means "do not clear".
pub fn remembered_for(clear_after_minutes: u32) -> Option<Duration> {
    let wanted = Duration::from_secs(u64::from(clear_after_minutes) * 60);
    match clear_after_minutes {
        0 => Some(FOREVER),
        _ => (wanted <= FOREVER).then_some(wanted),
    }
}

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum CustomError {
    #[error("the status text can have up to {} characters", Custom::MAX_TEXT)]
    Text,
    #[error("the status emoji is not valid")]
    Emoji,
}

/// Custom status: a short text and an emoji. Both may be empty.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Custom {
    text: String,
    emoji: String,
}

impl Custom {
    pub const MAX_TEXT: usize = 128;
    /// Enough for a composed emoji or a `:custom_name:`.
    pub const MAX_EMOJI: usize = 64;

    pub fn new(text: &str, emoji: &str) -> Result<Self, CustomError> {
        let (text, emoji) = (text.trim(), emoji.trim());
        if text.chars().count() > Self::MAX_TEXT || text.chars().any(char::is_control) {
            return Err(CustomError::Text);
        }
        if emoji.chars().count() > Self::MAX_EMOJI
            || emoji.chars().any(|c| c.is_control() || c.is_whitespace())
        {
            return Err(CustomError::Emoji);
        }
        Ok(Self {
            text: text.to_owned(),
            emoji: emoji.to_owned(),
        })
    }

    pub fn text(&self) -> &str {
        &self.text
    }
    pub fn emoji(&self) -> &str {
        &self.emoji
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_go_both_ways() {
        for s in ["online", "idle", "dnd", "invisible", "offline"] {
            assert_eq!(Status::parse(s).map(Status::as_str), Some(s));
        }
        assert_eq!(Status::parse("Online"), None);
        assert_eq!(Status::parse(""), None);
    }

    #[test]
    fn a_choice_wins_until_it_expires() {
        use Status::*;
        assert_eq!(while_connected(Some(Online), Some(Dnd)), Dnd);
        assert_eq!(while_connected(None, Some(Invisible)), Invisible);
        // Expired: nobody stays silenced or hidden for ever.
        assert_eq!(while_connected(Some(Dnd), None), Online);
        assert_eq!(while_connected(Some(Invisible), None), Online);
        assert_eq!(while_connected(Some(Idle), None), Idle);
        assert_eq!(while_connected(Some(Offline), None), Online);
        assert_eq!(while_connected(None, None), Online);
    }

    #[test]
    fn invisible_looks_offline() {
        assert_eq!(Status::Invisible.seen_by_others(), Status::Offline);
        assert_eq!(Status::Dnd.seen_by_others(), Status::Dnd);
    }

    #[test]
    fn duration_has_a_ceiling() {
        assert_eq!(remembered_for(0), Some(FOREVER));
        assert_eq!(remembered_for(30), Some(Duration::from_secs(1800)));
        assert_eq!(remembered_for(43_200), Some(FOREVER));
        assert_eq!(remembered_for(43_201), None);
        assert_eq!(remembered_for(u32::MAX), None);
    }

    #[test]
    fn custom_status_is_cleaned_and_limited() {
        let c = Custom::new("  Jugando ñ  ", "🎧").unwrap_or_default();
        assert_eq!((c.text(), c.emoji()), ("Jugando ñ", "🎧"));
        assert!(Custom::new(&"ñ".repeat(128), "👨‍👩‍👧‍👦").is_ok());
        assert_eq!(Custom::new(&"a".repeat(129), ""), Err(CustomError::Text));
        assert_eq!(Custom::new("a\nb", ""), Err(CustomError::Text));
        assert_eq!(Custom::new("", "a b"), Err(CustomError::Emoji));
    }
}
