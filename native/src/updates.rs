//! Updates of the shell itself, only in a release build: the feed is the `desktop-latest` release of the public repository
//! (DEFAULT_FEED, its packages signed with the key DEFAULT_PUBKEY checks), or another one given by
//! `HARNESSLY_UPDATE_URL` and `HARNESSLY_UPDATE_PUBKEY`; `HARNESSLY_UPDATE_URL=off` turns updates off. A check runs 3 s after start and then every 6 hours; a found version is
//! downloaded in the background and installed when the app quits, so a running window is never pulled away.
//! The web page itself needs none of this: it comes from the server on every load.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

pub const FIRST_CHECK: Duration = Duration::from_secs(3);
pub const CHECK_INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);

/// The feed the CI publishes (.github/workflows/native.yml): latest.json of the rolling `desktop-latest` release.
pub const DEFAULT_FEED: &str = "https://github.com/ly-solutions/harnessly/releases/download/desktop-latest/latest.json";
/// The public half of the updater key (minisign, base64 as Tauri takes it); the private half is in OpenBao
/// (infra/harnessly/desktop-updater) and in the repository's TAURI_SIGNING_PRIVATE_KEY secret.
pub const DEFAULT_PUBKEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEIxRkRFQkJCNTg2ODYyRUMKUldUc1ltaFl1K3Y5c2NMcUdQQnhIMjVkcU91MGJ5NFY0TjlpL0lObUR0ODZwa1pNa1d0Y0NWcC8K";

/// The feed and key of a release build: the environment's, else the built-in ones.
#[derive(Debug, Clone, PartialEq)]
pub struct Feed {
    pub url: url::Url,
    pub pubkey: String,
}

pub fn feed(env: &HashMap<String, String>, release: bool) -> Option<Feed> {
    if !release {
        return None;
    }
    let given = |key: &str| env.get(key).map(|s| s.trim()).filter(|s| !s.is_empty());
    let (url, pubkey) = match (given("HARNESSLY_UPDATE_URL"), given("HARNESSLY_UPDATE_PUBKEY")) {
        (Some("off"), _) => return None,
        (Some(url), Some(key)) => (url, key),
        (Some(_), None) => return None,
        (None, key) => (DEFAULT_FEED, key.unwrap_or(DEFAULT_PUBKEY)),
    };
    if pubkey.is_empty() {
        return None;
    }
    let url = url::Url::parse(url).ok().filter(|u| u.scheme() == "https" || u.scheme() == "http")?;
    Some(Feed { url, pubkey: pubkey.to_string() })
}

/// A downloaded update waiting for the app to quit.
#[derive(Default)]
pub struct Pending {
    feed: Mutex<Option<Feed>>,
    ready: Mutex<Option<(Update, Vec<u8>)>>,
    downloading: Mutex<Option<String>>,
}

impl Pending {
    pub fn configure(&self, feed: Option<Feed>) {
        *self.feed.lock().unwrap() = feed;
    }

    pub fn enabled(&self) -> bool {
        self.feed.lock().unwrap().is_some()
    }

    /// The downloaded version waiting to be installed.
    pub fn ready_version(&self) -> Option<String> {
        self.ready.lock().unwrap().as_ref().map(|(u, _)| u.version.clone())
    }
}

/// Checks the feed once: the new version, or None when there is none (or no feed). A found version starts its download.
pub async fn check(app: &AppHandle) -> Result<Option<String>, String> {
    let pending = app.state::<Pending>();
    let Some(feed) = pending.feed.lock().unwrap().clone() else { return Ok(None) };
    let updater = app
        .updater_builder()
        .endpoints(vec![feed.url.clone()])
        .map_err(|e| e.to_string())?
        .pubkey(feed.pubkey.clone())
        .build()
        .map_err(|e| e.to_string())?;
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else { return Ok(None) };
    let version = update.version.clone();
    {
        let ready = pending.ready.lock().unwrap();
        if ready.as_ref().is_some_and(|(u, _)| u.version == version) {
            return Ok(Some(version));
        }
        let mut downloading = pending.downloading.lock().unwrap();
        if downloading.as_deref() == Some(version.as_str()) {
            return Ok(Some(version));
        }
        *downloading = Some(version.clone());
    }
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let result = update.download(|_, _| {}, || {}).await;
        let pending = handle.state::<Pending>();
        *pending.downloading.lock().unwrap() = None;
        match result {
            Ok(bytes) => {
                *pending.ready.lock().unwrap() = Some((update, bytes));
                crate::tray::refresh(&handle, None);
            }
            Err(err) => eprintln!("[native] update download: {err}"),
        }
    });
    Ok(Some(version))
}

/// The periodic checks; does nothing without a feed.
pub fn start(app: AppHandle) {
    if !app.state::<Pending>().enabled() {
        return;
    }
    std::thread::spawn(move || {
        std::thread::sleep(FIRST_CHECK);
        loop {
            if let Err(err) = tauri::async_runtime::block_on(check(&app)) {
                eprintln!("[native] update check: {err}");
            }
            std::thread::sleep(CHECK_INTERVAL);
        }
    });
}

/// Installs the downloaded update now and starts the new version; false when none is downloaded yet.
pub fn install_now(app: &AppHandle) -> bool {
    let Some((update, bytes)) = app.state::<Pending>().ready.lock().unwrap().take() else { return false };
    if let Err(err) = update.install(bytes) {
        eprintln!("[native] update install: {err}");
        return false;
    }
    app.restart()
}

/// Installs a downloaded update; called when the app quits (on Windows the installer takes over from here).
pub fn install_on_quit(app: &AppHandle) {
    let Some((update, bytes)) = app.state::<Pending>().ready.lock().unwrap().take() else { return };
    if let Err(err) = update.install(bytes) {
        eprintln!("[native] update install: {err}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn env(pairs: &[(&str, &str)]) -> HashMap<String, String> {
        pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect()
    }

    #[test]
    fn a_release_build_follows_the_public_feed() {
        let got = feed(&env(&[("HARNESSLY_UPDATE_PUBKEY", "KEY")]), true).unwrap();
        assert_eq!(got.url.as_str(), DEFAULT_FEED);
        assert_eq!(feed(&env(&[]), true).map(|f| f.pubkey), (!DEFAULT_PUBKEY.is_empty()).then(|| DEFAULT_PUBKEY.to_string()));
        assert_eq!(feed(&env(&[("HARNESSLY_UPDATE_URL", "off"), ("HARNESSLY_UPDATE_PUBKEY", "KEY")]), true), None);
        assert_eq!(feed(&env(&[]), false), None);
    }

    #[test]
    fn a_given_feed_needs_its_key() {
        let both = env(&[("HARNESSLY_UPDATE_URL", "https://updates.example.com/{{target}}/{{current_version}}"), ("HARNESSLY_UPDATE_PUBKEY", "KEY")]);
        let got = feed(&both, true).unwrap();
        assert_eq!(got.pubkey, "KEY");
        assert!(got.url.as_str().starts_with("https://updates.example.com/"));
        assert_eq!(feed(&both, false), None);
        assert_eq!(feed(&env(&[("HARNESSLY_UPDATE_URL", "https://u.example.com")]), true), None);
        assert_eq!(feed(&env(&[("HARNESSLY_UPDATE_URL", "file:///x"), ("HARNESSLY_UPDATE_PUBKEY", "KEY")]), true), None);
        let blank = feed(&env(&[("HARNESSLY_UPDATE_URL", " "), ("HARNESSLY_UPDATE_PUBKEY", "KEY")]), true).unwrap();
        assert_eq!(blank.url.as_str(), DEFAULT_FEED);
    }

    #[test]
    fn nothing_pending_without_a_feed() {
        let pending = Pending::default();
        assert!(!pending.enabled());
        pending.configure(Some(Feed { url: url::Url::parse("https://u.example.com").unwrap(), pubkey: "K".into() }));
        assert!(pending.enabled());
    }
}
