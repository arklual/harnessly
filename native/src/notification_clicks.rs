//! Which window showed which notification, and for which chat, so a click on it brings that window back and opens the
//! chat there (`onNotificationClick`, the bridge's `notify.action`).

use std::collections::VecDeque;
use std::sync::Mutex;

/// The last notifications kept; an older one clicked brings back the focused or first window instead.
const KEEP: usize = 200;

#[derive(Default)]
pub struct Owners(Mutex<State>);

#[derive(Default)]
struct State {
    next: i32,
    shown: VecDeque<(i32, Click)>,
}

/// What a click on a notification goes back to: its window, and the chat or address the page asked to open.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Click {
    pub label: String,
    pub chat: Option<String>,
    pub url: Option<String>,
}

impl Click {
    /// The `harnessly:notification-click` event's detail for the page: what to open.
    pub fn detail(&self) -> serde_json::Value {
        let mut detail = serde_json::json!({ "action": "open" });
        if let Some(chat) = &self.chat {
            detail["chat"] = chat.clone().into();
        }
        if let Some(url) = &self.url {
            detail["url"] = url.clone().into();
        }
        detail
    }
}

/// A chat id or an address the page may attach: short and without control characters; anything else is dropped.
pub fn clean(value: Option<String>) -> Option<String> {
    value.filter(|v| !v.is_empty() && v.len() <= 2048 && !v.chars().any(char::is_control))
}

impl Owners {
    /// A new notification id for the window of this webview.
    pub fn remember(&self, click: Click) -> i32 {
        let mut st = self.0.lock().unwrap();
        st.next = st.next.checked_add(1).unwrap_or(1);
        let id = st.next;
        st.shown.push_back((id, click));
        while st.shown.len() > KEEP {
            st.shown.pop_front();
        }
        id
    }

    pub fn owner(&self, id: i32) -> Option<Click> {
        self.0.lock().unwrap().shown.iter().find(|(i, _)| *i == id).map(|(_, c)| c.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(label: &str) -> Click {
        Click { label: label.into(), ..Click::default() }
    }

    #[test]
    fn each_notification_knows_its_window() {
        let owners = Owners::default();
        let a = owners.remember(at("main"));
        let b = owners.remember(Click { label: "window-2".into(), chat: Some("tab-7".into()), url: None });
        assert_ne!(a, b);
        assert_eq!(owners.owner(a).map(|c| c.label).as_deref(), Some("main"));
        assert_eq!(owners.owner(b).and_then(|c| c.chat).as_deref(), Some("tab-7"));
        assert_eq!(owners.owner(b + 1), None);
    }

    #[test]
    fn the_click_tells_the_page_what_to_open() {
        let click = Click { label: "main".into(), chat: Some("tab-1".into()), url: Some("/c/tab-1".into()) };
        assert_eq!(click.detail(), serde_json::json!({ "action": "open", "chat": "tab-1", "url": "/c/tab-1" }));
        assert_eq!(at("main").detail(), serde_json::json!({ "action": "open" }));
    }

    #[test]
    fn drops_what_is_not_an_id_or_an_address() {
        assert_eq!(clean(Some("tab-1".into())).as_deref(), Some("tab-1"));
        assert_eq!(clean(Some(String::new())), None);
        assert_eq!(clean(Some("a\nb".into())), None);
        assert_eq!(clean(Some("x".repeat(2049))), None);
        assert_eq!(clean(None), None);
    }

    #[test]
    fn forgets_the_oldest_beyond_the_limit() {
        let owners = Owners::default();
        let first = owners.remember(at("main"));
        for _ in 0..KEEP {
            owners.remember(at("window-1"));
        }
        assert_eq!(owners.owner(first), None);
    }
}
