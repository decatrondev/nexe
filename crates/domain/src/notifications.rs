//! Who gets notified of a message, and why.

use uuid::Uuid;

/// What somebody wants to hear about in a server or channel.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Level {
    All,
    #[default]
    Mentions,
    Nothing,
}

impl Level {
    pub fn parse(s: &str) -> Option<Self> {
        Some(match s {
            "all" => Self::All,
            "mentions" => Self::Mentions,
            "nothing" => Self::Nothing,
            _ => return None,
        })
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::All => "all",
            Self::Mentions => "mentions",
            Self::Nothing => "nothing",
        }
    }
}

/// The channel's own choice wins over the server's.
pub fn effective(channel: Option<Level>, guild: Option<Level>) -> Level {
    channel.or(guild).unwrap_or_default()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Mention,
    RoleMention,
    Everyone,
    Reply,
    /// Any other message, for who asked for all of them.
    Message,
}

impl Kind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Mention => "mention",
            Self::RoleMention => "role_mention",
            Self::Everyone => "everyone",
            Self::Reply => "reply",
            Self::Message => "message",
        }
    }
}

/// How a message relates to one person.
#[derive(Debug, Clone, Copy, Default)]
pub struct Reach {
    pub mentioned: bool,
    pub everyone: bool,
    pub role: bool,
    pub replied: bool,
}

/// The most direct reason wins. `None` means they are not notified.
pub fn kind_for(reach: Reach, level: Level) -> Option<Kind> {
    match level {
        Level::Nothing => None,
        _ if reach.mentioned => Some(Kind::Mention),
        _ if reach.everyone => Some(Kind::Everyone),
        _ if reach.role => Some(Kind::RoleMention),
        _ if reach.replied => Some(Kind::Reply),
        Level::All => Some(Kind::Message),
        Level::Mentions => None,
    }
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Mentions {
    pub users: Vec<Uuid>,
    pub roles: Vec<Uuid>,
    pub everyone: bool,
}

impl Mentions {
    /// Reads `<@user>`, `<@&role>` and `@everyone`. Anything else is text.
    pub fn parse(content: &str) -> Self {
        let mut found = Self {
            everyone: content.contains("@everyone"),
            ..Self::default()
        };
        for piece in content.split("<@").skip(1) {
            let Some((id, _)) = piece.split_once('>') else {
                continue;
            };
            let (list, id) = match id.strip_prefix('&') {
                Some(id) => (&mut found.roles, id),
                None => (&mut found.users, id),
            };
            if let Ok(id) = id.parse() {
                if !list.contains(&id) {
                    list.push(id);
                }
            }
        }
        found
    }
}

/// Mentions count as their id, which is longer than the name people see.
const PREVIEW: usize = 200;

/// Start of the message, without cutting a character or a mention in half.
pub fn preview(content: &str) -> String {
    let Some((end, _)) = content.char_indices().nth(PREVIEW) else {
        return content.to_owned();
    };
    let head = &content[..end];
    let head = match head.rfind("<@") {
        Some(open) if !head[open..].contains('>') && content[open..].contains('>') => &head[..open],
        _ => head,
    };
    format!("{}...", head.trim_end())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_channel_wins_over_the_server() {
        use Level::*;
        assert_eq!(effective(None, None), Mentions);
        assert_eq!(effective(None, Some(Nothing)), Nothing);
        assert_eq!(effective(Some(All), Some(Nothing)), All);
        for l in [All, Mentions, Nothing] {
            assert_eq!(Level::parse(l.as_str()), Some(l));
        }
        assert_eq!(Level::parse("cualquiera"), None);
    }

    #[test]
    fn the_most_direct_reason_wins() {
        let all = Reach {
            mentioned: true,
            everyone: true,
            role: true,
            replied: true,
        };
        let steps = [
            (all, Kind::Mention),
            (
                Reach {
                    mentioned: false,
                    ..all
                },
                Kind::Everyone,
            ),
            (
                Reach {
                    role: true,
                    replied: true,
                    ..Reach::default()
                },
                Kind::RoleMention,
            ),
            (
                Reach {
                    replied: true,
                    ..Reach::default()
                },
                Kind::Reply,
            ),
        ];
        for (reach, kind) in steps {
            assert_eq!(kind_for(reach, Level::Mentions), Some(kind));
            assert_eq!(kind_for(reach, Level::All), Some(kind));
            assert_eq!(kind_for(reach, Level::Nothing), None);
        }
        assert_eq!(kind_for(Reach::default(), Level::Mentions), None);
        assert_eq!(kind_for(Reach::default(), Level::All), Some(Kind::Message));
    }

    #[test]
    fn finds_mentions_once_and_ignores_broken_ones() {
        let (a, b) = (Uuid::from_u128(1), Uuid::from_u128(2));
        let m = Mentions::parse(&format!("<@{a}> <@&{b}> <@{a}> <@x> <@{b}"));
        assert_eq!(m.users, [a]);
        assert_eq!(m.roles, [b]);
        assert!(!m.everyone);
        assert!(Mentions::parse("hola @everyone").everyone);
        assert_eq!(Mentions::parse("<@"), Mentions::default());
    }

    #[test]
    fn previews_do_not_cut_letters_or_mentions() {
        assert_eq!(preview("hola"), "hola");
        assert_eq!(preview(&"ñ".repeat(200)), "ñ".repeat(200));
        assert_eq!(preview(&"ñ".repeat(201)), format!("{}...", "ñ".repeat(200)));
        let text = format!("{} <@{}> fin", "a".repeat(180), Uuid::nil());
        assert_eq!(preview(&text), format!("{}...", "a".repeat(180)));
    }
}
