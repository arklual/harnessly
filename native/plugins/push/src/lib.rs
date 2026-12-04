//! Push of the Harnessly iOS app (HRN-1903). The Swift side (`ios/`) asks the person for notifications, gets the device
//! token of Apple's push service and keeps the notification a tap opened; the page reads both through the bridge
//! (`push.token`, `push.open`) and registers the token on its server, which sends through the hub's APNs key.
//! On other systems the plugin does nothing and the bridge does not offer push.

use tauri::plugin::{Builder, TauriPlugin};
use tauri::Runtime;

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_harnessly_push);

/// The plugin; register it once in the app's builder.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("harnessly-push")
        .setup(|_app, _api| {
            #[cfg(target_os = "ios")]
            _api.register_ios_plugin(init_plugin_harnessly_push)?;
            Ok(())
        })
        .build()
}
