// swift-tools-version:5.9
// Flipbook, the Mac app: edit a tutorial plan (scenes, sounds, order, text, volume) and render it
// with the fltut Python package. Build the .app with ../make_mac_app.sh.
import PackageDescription

let package = Package(
    name: "Flipbook",
    platforms: [.macOS(.v14)],
    targets: [
        .executableTarget(name: "Flipbook", path: "Sources/Flipbook")
    ]
)
