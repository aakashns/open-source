import AppKit

// Draw the same screen and clock at each macOS icon resolution.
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
        NSGradient(colors: [
            NSColor(srgbRed: 0.19, green: 0.41, blue: 1, alpha: 1),
            NSColor(srgbRed: 0.53, green: 0.24, blue: 0.93, alpha: 1),
            NSColor(srgbRed: 1, green: 0.31, blue: 0.46, alpha: 1)
        ])!.draw(in: tile, angle: -55)

        NSColor.white.setStroke()
        let screen = NSBezierPath(roundedRect: NSRect(x: 210, y: 336, width: 604, height: 430),
                                  xRadius: 62, yRadius: 62)
        screen.lineWidth = 48
        screen.stroke()
        let stand = NSBezierPath()
        stand.lineWidth = 48
        stand.lineCapStyle = .round
        stand.move(to: NSPoint(x: 392, y: 240))
        stand.line(to: NSPoint(x: 632, y: 240))
        stand.stroke()

        let clock = NSBezierPath()
        clock.appendArc(withCenter: NSPoint(x: 512, y: 551), radius: 132,
                        startAngle: 90, endAngle: 42)
        clock.move(to: NSPoint(x: 512, y: 625))
        clock.line(to: NSPoint(x: 512, y: 551))
        clock.line(to: NSPoint(x: 573, y: 511))
        clock.lineWidth = 40
        clock.lineCapStyle = .round
        clock.lineJoinStyle = .round
        clock.stroke()
        NSGraphicsContext.restoreGraphicsState()
        let suffix = scale == 1 ? "" : "@2x"
        let name = "icon_\(size)x\(size)\(suffix).png"
        try bitmap.representation(using: .png, properties: [:])!.write(to:
            URL(fileURLWithPath: CommandLine.arguments[1]).appendingPathComponent(name))
    }
}
