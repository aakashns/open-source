import AppKit

// Draw the same four-point sparkle at each macOS icon resolution.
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
        NSColor.white.setFill()
        tile.fill()
        context.translateBy(x: 512, y: 512)
        context.scaleBy(x: 824 / 64, y: 824 / 64)
        NSColor.black.setFill()
        for _ in 0..<4 {
            context.beginPath()
            context.move(to: CGPoint(x: -2, y: 21))
            context.addCurve(to: CGPoint(x: 2, y: 21),
                             control1: CGPoint(x: -1.6, y: 24), control2: CGPoint(x: 1.6, y: 24))
            context.addCurve(to: CGPoint(x: 21, y: 2),
                             control1: CGPoint(x: 4, y: 8), control2: CGPoint(x: 8, y: 4))
            context.addLine(to: CGPoint(x: -2, y: -2))
            context.closePath()
            context.fillPath()
            context.rotate(by: -.pi / 2)
        }
        NSGraphicsContext.restoreGraphicsState()
        let suffix = scale == 1 ? "" : "@2x"
        let name = "icon_\(size)x\(size)\(suffix).png"
        try bitmap.representation(using: .png, properties: [:])!.write(to:
            URL(fileURLWithPath: CommandLine.arguments[1]).appendingPathComponent(name))
    }
}
