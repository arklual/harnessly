//! The device token of a server, kept by the system and not by the page: the macOS Keychain, the Windows Credential
//! Manager, on Linux a file only its owner reads (0600) next to the app's config. One token per server origin, so a page
//! reads and replaces only its own server's token (`device.token.*` of the bridge).

/// The keychain service all tokens are filed under.
#[cfg_attr(not(any(target_os = "macos", windows)), allow(dead_code))]
pub const SERVICE: &str = "ru.harnessly.desktop";

/// The account name of a server's token: `device-token:<origin>`.
pub fn account(origin: &str) -> String {
    format!("device-token:{origin}")
}

/// A token the page may hand over: printable ASCII, no spaces, at most 4 KiB.
pub fn valid_token(token: &str) -> bool {
    !token.is_empty() && token.len() <= 4096 && token.bytes().all(|b| b.is_ascii_graphic())
}

#[cfg(any(target_os = "macos", windows))]
mod store {
    use super::{account, SERVICE};
    use std::path::Path;

    fn entry(origin: &str) -> Result<keyring::Entry, String> {
        keyring::Entry::new(SERVICE, &account(origin)).map_err(|e| e.to_string())
    }

    pub fn set(_dir: &Path, origin: &str, token: &str) -> Result<(), String> {
        entry(origin)?.set_password(token).map_err(|e| e.to_string())
    }

    pub fn get(_dir: &Path, origin: &str) -> Result<Option<String>, String> {
        match entry(origin)?.get_password() {
            Ok(token) => Ok(Some(token)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(err) => Err(err.to_string()),
        }
    }

    pub fn clear(_dir: &Path, origin: &str) -> Result<(), String> {
        match entry(origin)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(err.to_string()),
        }
    }
}

#[cfg(not(any(target_os = "macos", windows)))]
mod store {
    pub use super::file::{clear, get, set};
}

/// The file store: Linux, and the tests everywhere.
#[cfg_attr(any(target_os = "macos", windows), allow(dead_code))]
mod file {
    use std::collections::BTreeMap;
    use std::io::Write;
    use std::path::{Path, PathBuf};

    fn path(dir: &Path) -> PathBuf {
        dir.join("device-tokens.json")
    }

    fn read(dir: &Path) -> BTreeMap<String, String> {
        std::fs::read_to_string(path(dir)).ok().and_then(|raw| serde_json::from_str(&raw).ok()).unwrap_or_default()
    }

    fn write(dir: &Path, all: &BTreeMap<String, String>) -> Result<(), String> {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        let tmp = dir.join("device-tokens.json.tmp");
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&tmp).map_err(|e| e.to_string())?;
        file.write_all(serde_json::to_string(all).map_err(|e| e.to_string())?.as_bytes()).map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, path(dir)).map_err(|e| e.to_string())
    }

    pub fn set(dir: &Path, origin: &str, token: &str) -> Result<(), String> {
        let mut all = read(dir);
        all.insert(super::account(origin), token.to_string());
        write(dir, &all)
    }

    pub fn get(dir: &Path, origin: &str) -> Result<Option<String>, String> {
        Ok(read(dir).remove(&super::account(origin)))
    }

    pub fn clear(dir: &Path, origin: &str) -> Result<(), String> {
        let mut all = read(dir);
        if all.remove(&super::account(origin)).is_some() {
            write(dir, &all)?;
        }
        Ok(())
    }
}

pub use store::{clear, get, set};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_account_per_origin() {
        assert_eq!(account("https://hub.example.com"), "device-token:https://hub.example.com");
    }

    #[test]
    fn takes_only_a_plain_token() {
        assert!(valid_token("hl_dev_abc.DEF-123"));
        assert!(!valid_token(""));
        assert!(!valid_token("with space"));
        assert!(!valid_token("line\nbreak"));
        assert!(!valid_token(&"x".repeat(4097)));
    }

    #[test]
    fn the_file_keeps_each_origin_apart() {
        let dir = std::env::temp_dir().join(format!("harnessly-keychain-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        file::set(&dir, "https://a.example.com", "A").unwrap();
        file::set(&dir, "https://b.example.com", "B").unwrap();
        assert_eq!(file::get(&dir, "https://a.example.com").unwrap().as_deref(), Some("A"));
        file::clear(&dir, "https://a.example.com").unwrap();
        assert_eq!(file::get(&dir, "https://a.example.com").unwrap(), None);
        assert_eq!(file::get(&dir, "https://b.example.com").unwrap().as_deref(), Some("B"));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(dir.join("device-tokens.json")).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
        }
        let _ = std::fs::remove_dir_all(&dir);
    }
}
