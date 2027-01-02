// Fill the extension icon's transparent corners before iOS applies its mask.
import Foundation
import CoreGraphics
import ImageIO

let source = URL(fileURLWithPath: CommandLine.arguments[1]) as CFURL
let output = URL(fileURLWithPath: CommandLine.arguments[2]) as CFURL
let image = CGImageSourceCreateWithURL(source, nil)!
let canvas = CGContext(data: nil, width: 1024, height: 1024, bitsPerComponent: 8,
    bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
    bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
let bounds = CGRect(x: 0, y: 0, width: 1024, height: 1024)
canvas.setFillColor(gray: 1, alpha: 1)
canvas.fill(bounds)
canvas.interpolationQuality = .high
canvas.draw(CGImageSourceCreateImageAtIndex(image, 0, nil)!, in: bounds)
let png = CGImageDestinationCreateWithURL(output, "public.png" as CFString, 1, nil)!
CGImageDestinationAddImage(png, canvas.makeImage()!, nil)
precondition(CGImageDestinationFinalize(png))
