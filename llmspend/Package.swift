// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "LLMSpend", platforms: [.macOS(.v14)],
    targets: [
        .executableTarget(name: "LLMSpend"),
        .testTarget(name: "LLMSpendTests", dependencies: ["LLMSpend"])
    ]
)
