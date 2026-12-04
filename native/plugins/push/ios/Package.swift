// swift-tools-version:5.3
import PackageDescription

let package = Package(
    name: "tauri-plugin-harnessly-push",
    platforms: [.iOS(.v14)],
    products: [
        .library(name: "tauri-plugin-harnessly-push", type: .static, targets: ["tauri-plugin-harnessly-push"]),
    ],
    dependencies: [
        .package(name: "Tauri", path: "../.tauri/tauri-api"),
    ],
    targets: [
        .target(name: "tauri-plugin-harnessly-push", dependencies: [.byName(name: "Tauri")], path: "Sources"),
    ]
)
