import SwiftUI

// Render the actual menu bar panel and recording views with sample levels, without
// reading Keychain, recording from the microphone or capturing any desktop data.
@main @MainActor
struct StoreScreenshot {
    static func main() throws {
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        app.appearance = NSAppearance(named: .darkAqua)
        app.applicationIconImage = NSImage(contentsOfFile: ".build/Murmur.xcarchive/Products/Applications/Murmur.app/Contents/Resources/Murmur.icns")
        let setup = Setup(allowOpenAI: true)
        setup.hasKey = true
        setup.microphone = .authorized
        setup.listening = true
        setup.accessibility = true
        let bubble = Bubble()
        bubble.show(.recording)
        defer { bubble.show(.idle) }
        bubble.seconds = 42
        for _ in 0..<12 { bubble.meter.sample(0.73) }

        let controls = ControlPanel(setup: setup, toggle: {}, discard: {}, configure: {}, quit: {}, resumeSetup: {})
            .background(Color(white: 0.155))
            .clipShape(RoundedRectangle(cornerRadius: 15))
            .overlay(RoundedRectangle(cornerRadius: 15).stroke(.white.opacity(0.16)))
            .shadow(color: .black.opacity(0.4), radius: 25, y: 12)
        let accent = Color.white
        let screen = ZStack {
            LinearGradient(colors: [Color(white: 0.065), .black],
                           startPoint: .topTrailing, endPoint: .bottomLeading)
            RadialGradient(colors: [accent.opacity(0.13), .clear], center: .trailing,
                           startRadius: 50, endRadius: 870)
            HStack(spacing: 80) {
                VStack(alignment: .leading, spacing: 30) {
                    HStack(spacing: 14) {
                        Image(nsImage: app.applicationIconImage).resizable().frame(width: 60, height: 60)
                        Text("Murmur").font(.system(size: 32, weight: .semibold))
                    }
                    Text("Speak where\nyou ").foregroundColor(.white) + Text("type.").italic().foregroundColor(accent)
                    Text("Tap Fn to record. Finish with Fn to paste and press Return, or Shift + Fn to paste only.")
                        .font(.system(size: 26)).foregroundStyle(.white.opacity(0.86)).lineSpacing(5)
                    Text("Dictate into notes, messages and documents.")
                        .font(.system(size: 19)).foregroundStyle(accent)
                }.frame(width: 510, alignment: .leading).font(.system(size: 72, weight: .bold))
                controls
            }.padding(.bottom, 52)
            VStack { Spacer(); BubbleView(bubble: bubble) }.padding(.bottom, 16)
        }
        .frame(width: 1280, height: 800)
        .environment(\.colorScheme, .dark)

        let view = NSHostingView(rootView: screen)
        let rect = NSRect(x: 0, y: 0, width: 1280, height: 800)
        let window = NSWindow(contentRect: rect, styleMask: .borderless, backing: .buffered, defer: false)
        window.contentView = view
        window.setFrameOrigin(NSPoint(x: -5000, y: -5000))
        window.orderFrontRegardless()
        window.layoutIfNeeded()
        window.displayIfNeeded()
        RunLoop.main.run(until: Date().addingTimeInterval(0.25))
        let bitmap = view.bitmapImageRepForCachingDisplay(in: view.bounds)!
        view.cacheDisplay(in: view.bounds, to: bitmap)
        try bitmap.representation(using: .jpeg, properties: [.compressionFactor: 0.98])!.write(to: URL(fileURLWithPath: ".build/Murmur-Mac.jpg"))
    }
}
