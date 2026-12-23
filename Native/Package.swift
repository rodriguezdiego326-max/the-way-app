// swift-tools-version: 5.9
import PackageDescription

// Deliberately standalone. Not added to CapApp-SPM or registered in Capacitor.
// The Foundation Models path is compiled out by default; do not add its
// explicit fixture flag to the customer app, Staging, or a signed build.
let package = Package(
    name: "OnDeviceAskFixture",
    platforms: [.iOS(.v15)],
    products: [.library(name: "OnDeviceAskFixture", targets: ["OnDeviceAskFixture"])],
    targets: [
        .target(name: "OnDeviceAskFixture", resources: [.process("Resources")]),
        .testTarget(name: "OnDeviceAskFixtureTests", dependencies: ["OnDeviceAskFixture"])
    ]
)
