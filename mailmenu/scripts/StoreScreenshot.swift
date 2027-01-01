import AppKit

// Use the demo panel snapshot. No desktop or Google account access.
let _ = NSApplication.shared
let panel = NSImage(contentsOfFile: "app/build/store-panel.png")!
let icon = NSImage(contentsOfFile: "site/public/icon.png")!
let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 2560, pixelsHigh: 1600,
                              bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                              colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
let graphics = NSGraphicsContext(bitmapImageRep: bitmap)!
NSGraphicsContext.current = graphics
let context = graphics.cgContext
context.scaleBy(x: 2, y: 2)
let canvas = NSRect(x: 0, y: 0, width: 1280, height: 800)
let navy = NSColor(srgbRed: 0.015, green: 0.045, blue: 0.14, alpha: 1)
let sky = NSColor(srgbRed: 0.30, green: 0.83, blue: 1, alpha: 1)
let blue = NSColor(srgbRed: 0.03, green: 0.29, blue: 0.75, alpha: 1)
NSGradient(colors: [sky, blue, navy], atLocations: [0, 0.45, 1], colorSpace: .deviceRGB)!
    .draw(fromCenter: NSPoint(x: 1150, y: 770), radius: 0,
          toCenter: NSPoint(x: 1150, y: 770), radius: 1060, options: .drawsAfterEndingLocation)
func text(_ string: String, _ x: CGFloat, _ y: CGFloat, _ size: CGFloat,
          _ weight: NSFont.Weight, _ color: NSColor = .white) {
    (string as NSString).draw(at: NSPoint(x: x, y: y), withAttributes: [
        .font: NSFont.systemFont(ofSize: size, weight: weight), .foregroundColor: color,
    ])
}
icon.draw(in: NSRect(x: 92, y: 591, width: 86, height: 86))
text("MailMenu", 191, 612, 35, .semibold)
text("Mail and events", 96, 468, 70, .bold)
text("in your menu bar.", 96, 388, 70, .bold, sky)
text("Preview messages, clear your inbox", 100, 281, 30, .regular)
text("and join your next call.", 100, 242, 30, .regular)
text("Gmail  +  Google Calendar", 100, 138, 23, .medium, sky)
NSGraphicsContext.saveGraphicsState()
let shadow = NSShadow()
shadow.shadowColor = .black.withAlphaComponent(0.42)
shadow.shadowOffset = NSSize(width: 0, height: -24)
shadow.shadowBlurRadius = 52
shadow.set()
let height = 396 * panel.size.height / panel.size.width
panel.draw(in: NSRect(x: 784, y: (canvas.height - height) / 2, width: 396, height: height))
NSGraphicsContext.restoreGraphicsState()
try bitmap.representation(using: .jpeg, properties: [.compressionFactor: 0.98])!
    .write(to: URL(fileURLWithPath: "app/build/MailMenu-Mac.jpg"))
