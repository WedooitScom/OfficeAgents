// Draws the app icon (pixel art: a lit office building at night) and writes
// an .iconset folder. Usage: make-icon <output.iconset>  (then: iconutil -c icns <output.iconset>)
import AppKit

struct RGBA: Equatable { var r: UInt8, g: UInt8, b: UInt8, a: UInt8 = 255 }

func hex(_ v: UInt32) -> RGBA { RGBA(r: UInt8(v >> 16 & 0xff), g: UInt8(v >> 8 & 0xff), b: UInt8(v & 0xff)) }

let N = 32
var px = [[RGBA?]](repeating: [RGBA?](repeating: nil, count: N), count: N)

let navy = hex(0x0B111C), navyEdge = hex(0x1E2A3D), teal = hex(0x5EEAD4), tealDark = hex(0x2BA99A)
let wall = hex(0xE7E2D8), wallShade = hex(0xC9C2B4), glass = hex(0x1B3156), warm = hex(0xFFC98A), warmHi = hex(0xFFE2B0)

func set(_ x: Int, _ y: Int, _ c: RGBA) { if x >= 0, x < N, y >= 0, y < N { px[y][x] = c } }

// 1. Rounded night tile (cols/rows 1...30, corner radius 5) with a lighter border.
func inTile(_ x: Int, _ y: Int) -> Bool {
    let lo = 1, hi = 30, r = 5
    guard x >= lo, x <= hi, y >= lo, y <= hi else { return false }
    let cx = x < lo + r ? lo + r : (x > hi - r ? hi - r : x)
    let cy = y < lo + r ? lo + r : (y > hi - r ? hi - r : y)
    let dx = Double(x - cx), dy = Double(y - cy)
    return dx * dx + dy * dy <= Double(r * r) + 1.5
}
for y in 0..<N { for x in 0..<N where inTile(x, y) {
    let edge = !inTile(x - 1, y) || !inTile(x + 1, y) || !inTile(x, y - 1) || !inTile(x, y + 1)
    set(x, y, edge ? navyEdge : navy)
} }

// 2. The office building: light walls, rows of windows, some lit (agents at work).
for y in 9...26 { for x in 7...24 { set(x, y, x >= 22 ? wallShade : wall) } }
for x in 6...25 { set(x, 8, teal); set(x, 7, tealDark) }
var lit: UInt32 = 11
func next() -> UInt32 { lit = lit &* 1103515245 &+ 12345; return (lit >> 16) & 0x7fff }
for row in 0..<4 { for col in 0..<4 {
    let x0 = 9 + col * 4, y0 = 11 + row * 4
    let on = next() % 3 != 0
    for dy in 0..<2 { for dx in 0..<2 { set(x0 + dx, y0 + dy, on ? (dy == 0 && dx == 0 ? warmHi : warm) : glass) } }
} }
// 3. Door and the teal light of the lobby.
for y in 23...26 { for x in 14...17 { set(x, y, glass) } }
for x in 14...17 { set(x, 22, teal) }
for x in 4...27 { set(x, 27, tealDark) }

// MARK: - export

func render(_ size: Int) -> Data {
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size, bitsPerSample: 8,
                               samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
                               bytesPerRow: size * 4, bitsPerPixel: 32)!
    let data = rep.bitmapData!
    for y in 0..<size { for x in 0..<size {
        let c = px[y * N / size][x * N / size] // nearest neighbour: crisp pixels at every size
        let o = (y * size + x) * 4
        // premultiplied alpha (opaque or fully transparent only)
        if let c { data[o] = c.r; data[o + 1] = c.g; data[o + 2] = c.b; data[o + 3] = c.a }
        else { data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = 0 }
    } }
    return rep.representation(using: .png, properties: [:])!
}

let out = URL(fileURLWithPath: CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "AppIcon.iconset")
try? FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
for base in [16, 32, 128, 256, 512] {
    try! render(base).write(to: out.appendingPathComponent("icon_\(base)x\(base).png"))
    try! render(base * 2).write(to: out.appendingPathComponent("icon_\(base)x\(base)@2x.png"))
}
print("iconset écrit : \(out.path)")
