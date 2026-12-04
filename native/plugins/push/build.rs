// The commands of the Swift side (ios/Sources/HarnesslyPushPlugin.swift); the page calls them through the bridge.
const COMMANDS: &[&str] = &["token", "opened"];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).ios_path("ios").build();
}
