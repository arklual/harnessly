//! The menu-bar (tray) icon: how many chats work and how many wait for the person, the chats themselves, and the
//! shell's own actions (open, quick prompt, updates, quit). The page feeds it through the bridge's `tray.status`; a chat
//! picked here reaches the page as the `chat.open` event.

use serde::Deserialize;

/// The chats shown in the menu at most; the rest are a click away in the window.
pub const MAX_CHATS: usize = 8;
const MAX_TITLE: usize = 48;

#[derive(Debug, Clone, Default, PartialEq, Deserialize)]
pub struct Status {
    #[serde(default)]
    pub working: u32,
    #[serde(default)]
    pub waiting: u32,
    #[serde(default)]
    pub chats: Vec<Chat>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Chat {
    pub id: String,
    #[serde(default)]
    pub title: String,
    /// working | waiting | done | failed; anything else shows without a mark.
    #[serde(default)]
    pub state: String,
}

/// One line of the menu: an item to click (its id), a line only to read, or a separator.
#[derive(Debug, Clone, PartialEq)]
pub enum Entry {
    Item { id: String, text: String },
    Note(String),
    Separator,
}

pub struct Words {
    pub idle: &'static str,
    pub working: &'static str,
    pub waiting: &'static str,
    pub open: &'static str,
    pub quick: &'static str,
    pub check_updates: &'static str,
    pub restart_to_update: &'static str,
    pub quit: &'static str,
}

const EN: Words = Words {
    idle: "No agents at work",
    working: "working",
    waiting: "waiting for you",
    open: "Open Harnessly",
    quick: "Quick Prompt…",
    check_updates: "Check for Updates",
    restart_to_update: "Restart to Update",
    quit: "Quit Harnessly",
};

const RU: Words = Words {
    idle: "Агенты не работают",
    working: "работают",
    waiting: "ждут вас",
    open: "Открыть Harnessly",
    quick: "Быстрый запрос…",
    check_updates: "Проверить обновления",
    restart_to_update: "Перезапустить и обновить",
    quit: "Выйти из Harnessly",
};

/// The words of the person's language (the page tells it through `app.locale`).
pub fn words(locale: Option<&str>) -> &'static Words {
    match locale {
        Some(l) if l.starts_with("ru") => &RU,
        _ => &EN,
    }
}

pub const OPEN: &str = "tray-open";
pub const QUICK: &str = "tray-quick";
pub const CHECK_UPDATES: &str = "tray-check-updates";
pub const RESTART_TO_UPDATE: &str = "tray-restart-to-update";
pub const QUIT: &str = "tray-quit";
const CHAT_PREFIX: &str = "tray-chat:";

/// The chat a menu id stands for.
pub fn chat_of(id: &str) -> Option<&str> {
    id.strip_prefix(CHAT_PREFIX).filter(|c| !c.is_empty())
}

fn mark(state: &str) -> &'static str {
    match state {
        "working" => "● ",
        "waiting" => "◆ ",
        "done" => "✓ ",
        "failed" => "✕ ",
        _ => "",
    }
}

fn clip(title: &str) -> String {
    let title = title.trim();
    if title.chars().count() <= MAX_TITLE {
        return title.to_string();
    }
    let cut: String = title.chars().take(MAX_TITLE - 1).collect();
    format!("{}…", cut.trim_end())
}

/// The line with the counts, as the menu's first line and the tooltip show it.
pub fn summary(status: &Status, w: &Words) -> String {
    match (status.working, status.waiting) {
        (0, 0) => w.idle.to_string(),
        (n, 0) => format!("{n} {}", w.working),
        (0, m) => format!("{m} {}", w.waiting),
        (n, m) => format!("{n} {} · {m} {}", w.working, w.waiting),
    }
}

/// The text beside the icon in the macOS menu bar: the number of chats waiting for the person, nothing when none.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn title(status: &Status) -> Option<String> {
    (status.waiting > 0).then(|| status.waiting.to_string())
}

/// The whole menu for a status. `update_ready`: a downloaded update waits for a restart.
pub fn entries(status: &Status, w: &Words, updates: bool, update_ready: bool) -> Vec<Entry> {
    let mut out = vec![Entry::Note(summary(status, w))];
    let chats: Vec<&Chat> = status.chats.iter().filter(|c| !c.id.is_empty()).take(MAX_CHATS).collect();
    if !chats.is_empty() {
        out.push(Entry::Separator);
        for chat in chats {
            let name = if chat.title.trim().is_empty() { chat.id.as_str() } else { chat.title.as_str() };
            out.push(Entry::Item { id: format!("{CHAT_PREFIX}{}", chat.id), text: format!("{}{}", mark(&chat.state), clip(name)) });
        }
    }
    out.push(Entry::Separator);
    out.push(Entry::Item { id: OPEN.into(), text: w.open.into() });
    out.push(Entry::Item { id: QUICK.into(), text: w.quick.into() });
    if update_ready {
        out.push(Entry::Item { id: RESTART_TO_UPDATE.into(), text: w.restart_to_update.into() });
    } else if updates {
        out.push(Entry::Item { id: CHECK_UPDATES.into(), text: w.check_updates.into() });
    }
    out.push(Entry::Separator);
    out.push(Entry::Item { id: QUIT.into(), text: w.quit.into() });
    out
}

#[cfg(desktop)]
mod icon {
    use super::*;
    use std::sync::Mutex;
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
    use tauri::tray::{TrayIcon, TrayIconBuilder};
    use tauri::{AppHandle, Manager};

    /// The last status the page gave, to rebuild the menu when an update gets ready.
    #[derive(Default)]
    pub struct Tray {
        status: Mutex<Status>,
        icon: Mutex<Option<TrayIcon>>,
    }

    fn menu(app: &AppHandle, list: &[Entry]) -> tauri::Result<Menu<tauri::Wry>> {
        let menu = Menu::new(app)?;
        for entry in list {
            match entry {
                Entry::Item { id, text } => menu.append(&MenuItem::with_id(app, id, text, true, None::<&str>)?)?,
                Entry::Note(text) => menu.append(&MenuItem::new(app, text, false, None::<&str>)?)?,
                Entry::Separator => menu.append(&PredefinedMenuItem::separator(app)?)?,
            }
        }
        Ok(menu)
    }

    fn locale(app: &AppHandle) -> Option<String> {
        app.state::<crate::Shell>().config().locale
    }

    fn update_flags(app: &AppHandle) -> (bool, bool) {
        let pending = app.state::<crate::updates::Pending>();
        (pending.enabled(), pending.ready_version().is_some())
    }

    /// Puts the icon in the menu bar (tray); `on_menu` gets the picked item's id.
    pub fn create(app: &AppHandle, on_menu: fn(&AppHandle, &str)) -> tauri::Result<()> {
        let state = app.state::<Tray>();
        let status = state.status.lock().unwrap().clone();
        let w = words(locale(app).as_deref());
        let (updates, ready) = update_flags(app);
        let mut builder = TrayIconBuilder::with_id("harnessly")
            .menu(&menu(app, &entries(&status, w, updates, ready))?)
            .tooltip(format!("Harnessly — {}", summary(&status, w)))
            .show_menu_on_left_click(true)
            .on_menu_event(move |app, event| on_menu(app, event.id().as_ref()));
        if let Some(image) = app.default_window_icon() {
            builder = builder.icon(image.clone());
        }
        *state.icon.lock().unwrap() = Some(builder.build(app)?);
        Ok(())
    }

    /// The page's new status, or the same one again when an update got ready.
    pub fn refresh(app: &AppHandle, next: Option<Status>) {
        let state = app.state::<Tray>();
        if let Some(next) = next {
            *state.status.lock().unwrap() = next;
        }
        let status = state.status.lock().unwrap().clone();
        let Some(icon) = state.icon.lock().unwrap().clone() else { return };
        let w = words(locale(app).as_deref());
        let (updates, ready) = update_flags(app);
        if let Ok(m) = menu(app, &entries(&status, w, updates, ready)) {
            let _ = icon.set_menu(Some(m));
        }
        let _ = icon.set_tooltip(Some(format!("Harnessly — {}", summary(&status, w))));
        #[cfg(target_os = "macos")]
        let _ = icon.set_title(title(&status));
    }
}

#[cfg(desktop)]
pub use icon::{create, refresh, Tray};

#[cfg(test)]
mod tests {
    use super::*;

    fn chat(id: &str, title: &str, state: &str) -> Chat {
        Chat { id: id.into(), title: title.into(), state: state.into() }
    }

    #[test]
    fn counts_read_as_a_line() {
        let w = words(None);
        assert_eq!(summary(&Status::default(), w), "No agents at work");
        assert_eq!(summary(&Status { working: 2, ..Status::default() }, w), "2 working");
        assert_eq!(summary(&Status { waiting: 1, ..Status::default() }, w), "1 waiting for you");
        assert_eq!(summary(&Status { working: 2, waiting: 1, chats: vec![] }, words(Some("ru-RU"))), "2 работают · 1 ждут вас");
    }

    #[test]
    fn the_menu_bar_shows_only_who_waits() {
        assert_eq!(title(&Status { working: 3, ..Status::default() }), None);
        assert_eq!(title(&Status { waiting: 2, ..Status::default() }).as_deref(), Some("2"));
    }

    #[test]
    fn lists_the_chats_then_the_actions() {
        let status = Status {
            working: 1,
            waiting: 1,
            chats: vec![chat("tab-1", "Fix the build", "working"), chat("tab-2", "", "waiting"), chat("", "no id", "done")],
        };
        let list = entries(&status, words(None), true, false);
        assert_eq!(list[0], Entry::Note("1 working · 1 waiting for you".into()));
        assert_eq!(list[2], Entry::Item { id: "tray-chat:tab-1".into(), text: "● Fix the build".into() });
        assert_eq!(list[3], Entry::Item { id: "tray-chat:tab-2".into(), text: "◆ tab-2".into() });
        assert_eq!(list[4], Entry::Separator);
        let ids: Vec<&str> = list.iter().filter_map(|e| if let Entry::Item { id, .. } = e { Some(id.as_str()) } else { None }).collect();
        assert_eq!(ids, ["tray-chat:tab-1", "tray-chat:tab-2", OPEN, QUICK, CHECK_UPDATES, QUIT]);
        assert_eq!(chat_of("tray-chat:tab-1"), Some("tab-1"));
        assert_eq!(chat_of("tray-chat:"), None);
        assert_eq!(chat_of(OPEN), None);
    }

    #[test]
    fn a_ready_update_asks_for_a_restart() {
        let list = entries(&Status::default(), words(None), true, true);
        assert!(list.contains(&Entry::Item { id: RESTART_TO_UPDATE.into(), text: "Restart to Update".into() }));
        assert!(!list.iter().any(|e| matches!(e, Entry::Item { id, .. } if id == CHECK_UPDATES)));
        let none = entries(&Status::default(), words(None), false, false);
        assert!(!none.iter().any(|e| matches!(e, Entry::Item { id, .. } if id == CHECK_UPDATES || id == RESTART_TO_UPDATE)));
    }

    #[test]
    fn keeps_the_menu_short() {
        let many: Vec<Chat> = (0..20).map(|i| chat(&format!("tab-{i}"), &"x".repeat(80), "done")).collect();
        let list = entries(&Status { chats: many, ..Status::default() }, words(None), false, false);
        let chats: Vec<&Entry> = list.iter().filter(|e| matches!(e, Entry::Item { id, .. } if id.starts_with("tray-chat:"))).collect();
        assert_eq!(chats.len(), MAX_CHATS);
        if let Entry::Item { text, .. } = chats[0] {
            assert_eq!(text.chars().count(), 2 + MAX_TITLE);
            assert!(text.ends_with('…'));
        }
    }
}
