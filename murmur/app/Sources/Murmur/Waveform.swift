import AppKit

/// The mark occupies 28 × 22 points in the bubble. Other sizes scale uniformly.
enum Waveform {
    static let width = 28.0
    static let height = 22.0
    static let barWidth = 2.5
    static let gap = 1.75
    static let peaks = [7.5, 15.5, 11, 22, 13, 17.5, 7.5]
    static let minimum = 3.0

    static func draw(in bounds: CGRect, heights: [Double] = peaks, color: NSColor) {
        let scale = min(bounds.width / width, bounds.height / height)
        let left = bounds.midX - width * scale / 2
        let radius = barWidth * scale / 2
        color.setFill()
        for (i, value) in heights.enumerated() {
            let rect = CGRect(x: left + Double(i) * (gap + barWidth) * scale,
                              y: bounds.midY - value * scale / 2,
                              width: radius * 2, height: value * scale)
            NSBezierPath(roundedRect: rect, xRadius: radius, yRadius: radius).fill()
        }
    }

    @MainActor static func menuIcon(heights: [Double] = peaks) -> NSImage {
        let image = NSImage(size: NSSize(width: 18, height: 16), flipped: false) { bounds in
            draw(in: bounds, heights: heights, color: .black)
            return true
        }
        image.isTemplate = true
        image.accessibilityDescription = "Murmur"
        return image
    }
}
