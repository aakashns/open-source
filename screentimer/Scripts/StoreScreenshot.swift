import AppKit

// Render the app's actual overlay view over an original background, using sample
// time instead of capturing a user's desktop. Run from the project directory.
@main
struct StoreScreenshot {
    static func main() throws {
        _ = NSApplication.shared
        let canvas = NSRect(x: 0, y: 0, width: 1280, height: 800)
        let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 2560, pixelsHigh: 1600,
                                      bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                                      colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
        let graphics = NSGraphicsContext(bitmapImageRep: bitmap)!
        NSGraphicsContext.current = graphics
        let context = graphics.cgContext
        context.scaleBy(x: 2, y: 2)
        let colors: [Int] = [0x080826, 0x302886, 0x6242dc, 0xb066fb, 0xf794bf, 0xffcdac]
        let palette: [NSColor] = colors.map { rgb in
            NSColor(srgbRed: CGFloat(rgb >> 16) / 255, green: CGFloat(rgb >> 8 & 255) / 255,
                    blue: CGFloat(rgb & 255) / 255, alpha: 1)
        }
        NSGradient(colors: Array(palette.prefix(4)))!.draw(in: canvas, angle: -18)
        for i in 0..<5 {
            let y = CGFloat(i) * 87
            let wave = NSBezierPath()
            wave.move(to: .init(x: 0, y: 420 - y))
            wave.curve(to: .init(x: 1280, y: 670 - y * 1.4),
                       controlPoint1: .init(x: 610, y: -150 - y / 2),
                       controlPoint2: .init(x: 750 + y, y: 710 - y))
            wave.line(to: .init(x: 1280, y: 0))
            wave.line(to: .zero)
            wave.close()
            NSGradient(colors: [palette[0], palette[1], palette[4 - i % 3], palette[5 - i % 3]])!
                .draw(in: wave, angle: 24 + CGFloat(i) * 9)
        }

        let view = DigitsView()
        let fontSize = canvas.height * OverlaySize.large.fontScale
        let inset = (fontSize * 0.14).rounded()
        let font = NSFont.monospacedDigitSystemFont(ofSize: fontSize, weight: .semibold)
        let attributes: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: NSColor.white]
        let size = view.setContent(NSAttributedString(string: "02:18", attributes: attributes),
                                   reference: NSAttributedString(string: "00:00", attributes: attributes),
                                   inset: inset, shadowBlur: fontSize * 0.06)
        view.frame.size = size
        context.saveGState()
        context.translateBy(x: canvas.width - 16 - view.inkSize.width - inset,
                            y: canvas.height - 20 - view.inkSize.height - inset)
        context.setAlpha(OverlayTransparency.low.alpha)
        view.draw(view.bounds)
        context.restoreGState()

        func label(_ text: String, x: CGFloat, y: CGFloat, size: CGFloat, weight: NSFont.Weight) {
            (text as NSString).draw(at: NSPoint(x: x, y: y), withAttributes: [
                .font: NSFont.systemFont(ofSize: size, weight: weight), .foregroundColor: NSColor.white])
        }
        let icon = NSImage(contentsOfFile: "site/public/icon.png")!
        icon.draw(in: NSRect(x: 62, y: 615, width: 78, height: 78))
        label("Screen Timer", x: 149, y: 635, size: 32, weight: .semibold)
        label("Today’s screen time", x: 68, y: 498, size: 64, weight: .bold)
        label("at a glance.", x: 68, y: 426, size: 64, weight: .bold)
        label("Choose a corner. Click right through.", x: 70, y: 354, size: 29, weight: .medium)
        try bitmap.representation(using: .jpeg, properties: [.compressionFactor: 0.97])!
            .write(to: URL(fileURLWithPath: "build/ScreenTimer-Mac.jpg"))
    }
}
