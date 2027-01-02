import AppKit

// Draw the same three bars at each macOS icon resolution.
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
        NSColor(srgbRed: 0.396, green: 0.91, blue: 0.69, alpha: 1).setFill()
        tile.fill()
        NSColor(srgbRed: 0.035, green: 0.145, blue: 0.106, alpha: 1).setStroke()
        for index in 0..<3 {
            let x = 306 + 206 * index
            let bar = NSBezierPath()
            bar.lineWidth = 126
            bar.lineCapStyle = .round
            bar.move(to: NSPoint(x: x, y: 318))
            bar.line(to: NSPoint(x: x, y: 458 + 125 * index))
            bar.stroke()
        }
        NSGraphicsContext.restoreGraphicsState()
        let suffix = scale == 1 ? "" : "@2x"
        let name = "icon_\(size)x\(size)\(suffix).png"
        try bitmap.representation(using: .png, properties: [:])!.write(to:
            URL(fileURLWithPath: CommandLine.arguments[1]).appendingPathComponent(name))
    }
}
