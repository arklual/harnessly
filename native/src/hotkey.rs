//! The system-wide hotkey of the quick prompt: from any app it brings the Harnessly window forward on a new chat's prompt
//! (the bridge's `quick.prompt` event). The key is `quickPromptHotkey` of the app's config.json: absent means
//! DEFAULT (and FALLBACK when another app holds it), an empty string turns the hotkey off.

pub const DEFAULT: &str = "Alt+Space";
pub const FALLBACK: &str = "CommandOrControl+Shift+Space";
pub const CONFIG_KEY: &str = "quickPromptHotkey";

/// The shortcuts to try in order, the first that registers wins.
pub fn candidates(configured: Option<&serde_json::Value>) -> Vec<String> {
    match configured {
        None | Some(serde_json::Value::Null) => vec![DEFAULT.to_string(), FALLBACK.to_string()],
        Some(serde_json::Value::String(s)) if s.trim().is_empty() => vec![],
        Some(serde_json::Value::String(s)) => vec![s.trim().to_string()],
        Some(_) => vec![DEFAULT.to_string(), FALLBACK.to_string()],
    }
}

#[cfg(desktop)]
pub fn register(app: &tauri::AppHandle, configured: Option<&serde_json::Value>, on_press: fn(&tauri::AppHandle)) {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
    for text in candidates(configured) {
        let Ok(shortcut) = text.parse::<Shortcut>() else {
            eprintln!("[native] quick prompt hotkey {text:?} is not a shortcut");
            continue;
        };
        let registered = app.global_shortcut().on_shortcut(shortcut, move |app, _, event| {
            if event.state == ShortcutState::Pressed {
                on_press(app);
            }
        });
        match registered {
            Ok(()) => return,
            Err(err) => eprintln!("[native] quick prompt hotkey {text}: {err}"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_default_falls_back_when_taken() {
        assert_eq!(candidates(None), [DEFAULT, FALLBACK]);
        assert_eq!(candidates(Some(&json!(null))), [DEFAULT, FALLBACK]);
        assert_eq!(candidates(Some(&json!(42))), [DEFAULT, FALLBACK]);
    }

    #[test]
    fn the_person_may_pick_one_or_none() {
        assert_eq!(candidates(Some(&json!(" Ctrl+Alt+H "))), ["Ctrl+Alt+H"]);
        assert!(candidates(Some(&json!(""))).is_empty());
    }

    #[cfg(desktop)]
    #[test]
    fn the_defaults_parse() {
        use tauri_plugin_global_shortcut::Shortcut;
        assert!(DEFAULT.parse::<Shortcut>().is_ok());
        assert!(FALLBACK.parse::<Shortcut>().is_ok());
    }
}
