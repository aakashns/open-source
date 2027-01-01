import AppKit

// Draw the same envelope and unread badge at each macOS icon resolution.
for size in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let pixels = size * scale
        let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels,
                                      bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                                      colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)!
        let context = NSGraphicsContext.current!.cgContext
        context.scaleBy(x: CGFloat(pixels) / 1024, y: CGFloat(pixels) / 1024)
        let tile = NSBezierPath(roundedRect: NSRect(x: 100, y: 100, width: 824, height: 824),
                                xRadius: 186, yRadius: 186)
        let shadow = NSShadow()
        shadow.shadowColor = .black.withAlphaComponent(0.26)
        shadow.shadowBlurRadius = CGFloat(pixels) * 0.028
        shadow.shadowOffset = NSSize(width: 0, height: -CGFloat(pixels) * 0.018)
        NSGraphicsContext.saveGraphicsState()
        shadow.set()
        NSColor.black.setFill()
        tile.fill()
        NSGraphicsContext.restoreGraphicsState()
        let blue = NSColor(srgbRed: 0.025, green: 0.22, blue: 0.76, alpha: 1)
        let cyan = NSColor(srgbRed: 0.16, green: 0.83, blue: 1, alpha: 1)
        NSGradient(starting: cyan, ending: blue)!.draw(in: tile, angle: -75)
        let envelope = NSBezierPath(roundedRect: NSRect(x: 205, y: 281, width: 614, height: 446),
                                    xRadius: 66, yRadius: 66)
        NSGraphicsContext.saveGraphicsState()
        shadow.set()
        NSColor.white.setFill()
        envelope.fill()
        NSGraphicsContext.restoreGraphicsState()
        NSGraphicsContext.saveGraphicsState()
        envelope.addClip()
        let flap = NSBezierPath()
        flap.move(to: NSPoint(x: 189, y: 700))
        flap.line(to: NSPoint(x: 466, y: 482))
        flap.curve(to: NSPoint(x: 558, y: 482), controlPoint1: NSPoint(x: 495, y: 459),
                   controlPoint2: NSPoint(x: 529, y: 459))
        flap.line(to: NSPoint(x: 835, y: 700))
        flap.lineWidth = 45
        NSColor(srgbRed: 0.045, green: 0.51, blue: 0.96, alpha: 1).setStroke()
        flap.stroke()
        NSGraphicsContext.restoreGraphicsState()
        let badge = NSBezierPath(ovalIn: NSRect(x: 632, y: 558, width: 232, height: 232))
        badge.lineWidth = 35
        NSColor(srgbRed: 0.045, green: 0.60, blue: 0.97, alpha: 1).setStroke()
        badge.stroke()
        NSGradient(starting: NSColor(srgbRed: 1, green: 0.49, blue: 0.31, alpha: 1),
                   ending: NSColor(srgbRed: 1, green: 0.13, blue: 0.27, alpha: 1))!.draw(in: badge, angle: -80)
        NSGraphicsContext.restoreGraphicsState()
        let suffix = scale == 1 ? "" : "@2x"
        let name = "icon_\(size)x\(size)\(suffix).png"
        try bitmap.representation(using: .png, properties: [:])!.write(to:
            URL(fileURLWithPath: CommandLine.arguments[1]).appendingPathComponent(name))
    }
}
