// Used by hide-check.mjs: how much of the test window's area differs between the pictures.
import AppKit
let dir = CommandLine.arguments[1], pid = Int32(CommandLine.arguments[2])!
let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? []
guard let w = list.first(where: { ($0[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value == pid }),
      let bd = w[kCGWindowBounds as String] as? NSDictionary, let r = CGRect(dictionaryRepresentation: bd) else { print("test window not found"); exit(1) }
func load(_ n: String) -> NSBitmapImageRep { NSBitmapImageRep(data: try! Data(contentsOf: URL(fileURLWithPath: dir + "/" + n)))! }
let a = load("with.jpg"), b = load("without.jpg"), c = load("again.jpg")
let s = CGFloat(a.pixelsWide) / CGDisplayBounds(CGMainDisplayID()).width
func diff(_ p: NSBitmapImageRep, _ q: NSBitmapImageRep) -> Int {
  var d = 0, n = 0
  for y in stride(from: Int((r.minY + 4) * s), to: Int((r.maxY - 4) * s), by: 3) { for x in stride(from: Int((r.minX + 4) * s), to: Int((r.maxX - 4) * s), by: 3) {
    guard let u = p.colorAt(x: x, y: y), let v = q.colorAt(x: x, y: y) else { continue }
    n += 1; if abs(u.redComponent - v.redComponent) + abs(u.greenComponent - v.greenComponent) + abs(u.blueComponent - v.blueComponent) > 0.02 { d += 1 }
  } }
  return n == 0 ? -1 : d * 100 / n
}
print("test window area: \(diff(a, b))% changed once the window was left out, \(diff(b, c))% between two pictures that both leave it out")
