import SwiftUI
@main @MainActor
struct BubbleCheck {
    static func main() throws {
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        let bubble = Bubble()
        let front = NSWorkspace.shared.frontmostApplication
        for phase in [Bubble.Phase.recording, .transcribing, .submitQueued, .notice("Transcript copied. Press ⌘V to paste.")] {
            bubble.show(phase)
            if phase == .recording {
                bubble.seconds = 42
                for _ in 0..<10 { bubble.meter.sample(0.72) }
            }
            RunLoop.main.run(until: Date().addingTimeInterval(0.12))
            let panel = app.windows.compactMap { $0 as? NSPanel }.first { $0.isVisible }!
            let frame = NSScreen.main!.visibleFrame
            print(phase, panel.frame, frame, "key", panel.isKeyWindow)
            precondition(!panel.isKeyWindow && panel.ignoresMouseEvents)
            precondition(front == NSWorkspace.shared.frontmostApplication)
            precondition(abs(panel.frame.midX - frame.midX) <= 1 && panel.frame.minY == frame.minY + 16)
            if [.recording, .transcribing, .submitQueued].contains(phase) {
                // The transparent shadow margin is 16 points on each side.
                precondition(panel.frame.width - 32 == 94)
                precondition(panel.frame.height - 32 == 36)
            }
            if phase == .recording, let view = panel.contentView,
               let bitmap = view.bitmapImageRepForCachingDisplay(in: view.bounds) {
                view.cacheDisplay(in: view.bounds, to: bitmap)
                try bitmap.representation(using: .png, properties: [:])!.write(to:
                    URL(fileURLWithPath: ".build/bubble.png"))
            }
        }
        bubble.show(.idle)
        precondition(!app.windows.contains(where: { $0.isVisible }))
        print("Bubble checks passed")
    }
}
