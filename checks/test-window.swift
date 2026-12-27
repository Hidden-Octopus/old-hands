// A harmless window to try Old Hands on. Its buttons only change a number in this window.
// Build: swiftc -o build/TestWindow checks/test-window.swift     Run: build/TestWindow build
import AppKit

let dir = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "."
let app = NSApplication.shared
app.setActivationPolicy(.accessory)

func log(_ s: String) {
  let line = "\(ISO8601DateFormatter().string(from: Date())) \(s)\n"
  let p = dir + "/test-window.log"
  if let h = FileHandle(forWritingAtPath: p) { h.seekToEndOfFile(); h.write(line.data(using: .utf8)!); h.closeFile() }
  else { try? line.write(toFile: p, atomically: true, encoding: .utf8) }
}

final class T: NSObject, NSTextFieldDelegate {
  let say = NSTextField(wrappingLabelWithString: "Old Hands is about to try some clicks in this window. Nothing here is real.")
  let count = NSTextField(labelWithString: "Count: 0    Pretend messages sent: 0")
  let field = NSTextField(string: "")
  let start = NSButton(title: "I'm ready", target: nil, action: nil)
  var n = 0, sent = 0
  func show() { count.stringValue = "Count: \(n)    Pretend messages sent: \(sent)" }
  @objc func add() { n += 1; show(); log("add n=\(n)") }
  @objc func ready() { log("ready"); start.isEnabled = false }
  @objc func send() { sent += 1; show(); log("send sent=\(sent)") }
  func controlTextDidChange(_ o: Notification) { log("typed \(field.stringValue.count) characters\(field.stringValue == "Hello from Old Hands" ? ", exactly right" : "")") }
}
let t = T()
// A panel that never takes the keyboard away from whatever the person is doing.
let w = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 460, height: 230), styleMask: [.titled, .closable, .nonactivatingPanel], backing: .buffered, defer: false)
w.title = "Old Hands test window (nothing here is real)"
w.level = .floating
w.hidesOnDeactivate = false
w.becomesKeyOnlyIfNeeded = true
t.say.font = .boldSystemFont(ofSize: 14)
t.field.placeholderString = "Practice note"
t.field.delegate = t
let add = NSButton(title: "Add one", target: t, action: #selector(T.add))
let send = NSButton(title: "Send pretend message", target: t, action: #selector(T.send))
t.start.target = t; t.start.action = #selector(T.ready)
let row = NSStackView(views: [add, send, t.start]); row.spacing = 12
let stack = NSStackView(views: [t.say, t.count, t.field, row])
stack.orientation = .vertical; stack.alignment = .leading; stack.spacing = 14
stack.edgeInsets = NSEdgeInsets(top: 16, left: 18, bottom: 16, right: 18)
w.contentView = stack
if let s = NSScreen.main { w.setFrameOrigin(NSPoint(x: s.visibleFrame.maxX - 480, y: s.visibleFrame.minY + 20)) }
w.orderFrontRegardless()

func center(_ v: NSView) -> [String: Double] {
  let r = w.convertToScreen(v.convert(v.bounds, to: nil))
  let h = NSScreen.screens[0].frame.height
  return ["x": Double(r.midX), "y": Double(h - r.midY)]
}
// Tells the test script where things are, and shows the line the script wants the person to read.
Timer.scheduledTimer(withTimeInterval: 0.3, repeats: true) { _ in
  let spots = ["add": center(add), "send": center(send), "field": center(t.field)]
  if let d = try? JSONSerialization.data(withJSONObject: spots) { try? d.write(to: URL(fileURLWithPath: dir + "/test-window-spots.json"), options: .atomic) }
  if let s = try? String(contentsOfFile: dir + "/test-window-say.txt", encoding: .utf8), !s.isEmpty, s != t.say.stringValue { t.say.stringValue = s }
}
final class D: NSObject, NSApplicationDelegate { func applicationShouldTerminateAfterLastWindowClosed(_ a: NSApplication) -> Bool { true } }
let d = D(); app.delegate = d
log("open")
app.run()
