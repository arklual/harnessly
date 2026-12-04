//! Which addresses stay in the window, which go to the system browser and which are dropped.

use url::Url;

#[cfg(any(windows, target_os = "android"))]
pub const APP_ORIGIN: &str = "http://tauri.localhost";
#[cfg(not(any(windows, target_os = "android")))]
pub const APP_ORIGIN: &str = "tauri://localhost";

/// The system opener only handles web links and email addresses.
pub fn external_url(raw: &str) -> Option<Url> {
    let url = Url::parse(raw).ok()?;
    matches!(url.scheme(), "http" | "https" | "mailto").then_some(url)
}

/// The bundled connect page also opens with a query when the user chooses Switch Server.
pub fn is_connect_page(url: &Url) -> bool {
    &url[..url::Position::BeforePath] == APP_ORIGIN && matches!(url.path(), "" | "/" | "/index.html")
}

pub fn is_active_hub(caller: &Url, current: Option<&str>) -> bool {
    matches!(caller.scheme(), "http" | "https")
        && !is_app_asset(caller)
        && current
            .and_then(|raw| Url::parse(raw).ok())
            .is_some_and(|url| url.origin() == caller.origin())
}

pub fn is_theme_source(value: &str) -> bool {
    matches!(value, "dark" | "light" | "system")
}

/// The app's own pages: `tauri://localhost` on macOS and Linux, `http(s)://tauri.localhost` on Windows and Android.
pub fn is_app_asset(url: &Url) -> bool {
    url.scheme() == "tauri" || (matches!(url.scheme(), "http" | "https") && url.host_str() == Some("tauri.localhost"))
}

#[derive(Debug, PartialEq, Eq)]
pub enum Navigation {
    /// Load in the window.
    Stay,
    /// Hand email links to the system.
    External,
    /// Drop.
    Deny,
}

/// The window behaves like a browser tab of the site: web addresses load in it, so a sign-in through another origin
/// (an identity provider) works. The desktop bridge is scoped to the configured origin by the ACL, so a foreign page
/// in the window gets no native calls.
pub fn navigation(target: &Url) -> Navigation {
    if is_app_asset(target) || matches!(target.scheme(), "http" | "https") {
        Navigation::Stay
    } else if target.scheme() == "mailto" {
        Navigation::External
    } else {
        Navigation::Deny
    }
}

/// The ACL pattern for the bridge capability: every page of the origin the window was pointed at.
pub fn origin_pattern(raw: &str) -> Option<String> {
    let url = Url::parse(raw).ok()?;
    url.origin().is_tuple().then(|| format!("{}/*", url.origin().ascii_serialization()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn external_urls() {
        let allowed = |raw| external_url(raw).is_some();
        assert!(allowed("http://example.com"));
        assert!(allowed("HTTPS://example.com"));
        assert!(allowed("mailto:a@example.com"));
        assert!(!allowed("javascript:alert(1)"));
        assert!(!allowed("file:///etc/passwd"));
        assert!(!allowed("data:text/html,x"));
        assert!(!allowed("not a url"));
        assert!(!allowed("tel:+1234"));
        assert!(!allowed("harnessly://open/chat"));
        assert!(!allowed("ftp://example.com"));
        assert!(!allowed("ms-settings:"));
    }

    #[test]
    fn only_the_bundled_page_can_connect() {
        let is_connect = |s: &str| is_connect_page(&Url::parse(s).unwrap());
        assert!(is_connect(APP_ORIGIN));
        assert!(is_connect(&format!("{APP_ORIGIN}/")));
        assert!(is_connect(&format!("{APP_ORIGIN}/index.html?connect=1")));
        assert!(!is_connect("https://hub.example.com/index.html"));
        assert!(!is_connect("tauri://localhost.evil.example.com/index.html"));
        assert!(!is_connect("tauri://localhost/other.html"));
        assert!(!is_connect("http://tauri.localhost:8022/index.html"));
    }

    #[test]
    fn only_the_current_hub_keeps_bridge_access() {
        let caller = Url::parse("https://one.example.com/chat").unwrap();
        assert!(is_active_hub(&caller, Some("https://one.example.com/agents")));
        assert!(!is_active_hub(&caller, Some("https://two.example.com")));
        assert!(!is_active_hub(&caller, Some("http://one.example.com")));
        assert!(!is_active_hub(&caller, Some("https://one.example.com:8443")));
        assert!(!is_active_hub(&caller, None));
        let asset = Url::parse("http://tauri.localhost/index.html").unwrap();
        assert!(!is_active_hub(&asset, Some(asset.as_str())));
    }

    #[test]
    fn origins() {
        assert_eq!(origin_pattern("https://hub.example.com/agents").as_deref(), Some("https://hub.example.com/*"));
        assert_eq!(origin_pattern("http://127.0.0.1:8022").as_deref(), Some("http://127.0.0.1:8022/*"));
        assert_eq!(origin_pattern("data:x"), None);
    }

    #[test]
    fn navigation_policy() {
        let nav = |s: &str| navigation(&Url::parse(s).unwrap());
        assert_eq!(nav("https://id.example.com/login"), Navigation::Stay);
        assert_eq!(nav("tauri://localhost/index.html"), Navigation::Stay);
        assert_eq!(nav("http://tauri.localhost/index.html"), Navigation::Stay);
        assert_eq!(nav("mailto:a@example.com"), Navigation::External);
        assert_eq!(nav("javascript:alert(1)"), Navigation::Deny);
        assert_eq!(nav("file:///etc/passwd"), Navigation::Deny);
        assert_eq!(nav("tel:+1234"), Navigation::Deny);
    }

    #[test]
    fn themes() {
        assert!(is_theme_source("dark") && is_theme_source("light") && is_theme_source("system"));
        assert!(!is_theme_source("blue"));
    }
}
