import AppKit

// Draw the same paired wave peaks at each macOS icon resolution.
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
        NSGradient(starting: NSColor(white: 0.22, alpha: 1),
                   ending: NSColor(white: 0.045, alpha: 1))!.draw(in: tile, angle: -90)
        for (index, height) in [112, 264, 446, 228, 390, 244, 112].enumerated() {
            let rect = NSRect(x: 228 + 84 * index, y: 512 - height / 2, width: 64, height: height)
            let bar = NSBezierPath(roundedRect: rect, xRadius: 32, yRadius: 32)
            NSGradient(starting: NSColor(white: 1.0, alpha: 1),
                       ending: NSColor(white: 0.85, alpha: 1))!.draw(in: bar, angle: -90)
        }
        NSGraphicsContext.restoreGraphicsState()
        let suffix = scale == 1 ? "" : "@2x"
        let name = "icon_\(size)x\(size)\(suffix).png"
        try bitmap.representation(using: .png, properties: [:])!.write(to:
            URL(fileURLWithPath: CommandLine.arguments[1]).appendingPathComponent(name))
    }
}
