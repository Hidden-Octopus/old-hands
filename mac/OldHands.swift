// Old Hands helper app. Builds with the Xcode Command Line Tools (swiftc), no Xcode needed.
// Runs on macOS 11 or later, Intel or Apple silicon.
//
// It does four things:
//   1. sees the screen (Screen Recording permission)
//   2. moves a visible pointer and clicks or types (Accessibility permission)
//   3. shows a card the person must click before risky actions
//   4. stops at once on Esc Esc, and pauses when the person grabs the mouse or keyboard
//
// It has no network code. It talks only to the Old Hands server over a private Unix socket.

import AppKit
import ApplicationServices
import Carbon.HIToolbox // keyboard layout, and whether a password box has the keyboard
import CoreGraphics
import QuartzCore

// AppKit must exist before any window or menu bar item is made.
let app = NSApplication.shared
app.setActivationPolicy(.accessory)

let MAGIC: Int64 = 0x01D4A4D5 // marks events we post, so we can tell them from the person's
let HID_STATE: Int64 = 1           // CGEventSourceStateID.hidSystemState: a real keyboard or mouse

// MARK: - Arguments

var socketPath = ""
var mode = "practice"
var pointerName = "Old Hands"
var pointerImagePath = ""
do {
  var it = CommandLine.arguments.dropFirst().makeIterator()
  while let a = it.next() {
    switch a {
    case "--socket": socketPath = it.next() ?? ""
    case "--mode": mode = (it.next() == "ask") ? "ask" : "practice"
    case "--name": pointerName = it.next() ?? pointerName
    case "--image": pointerImagePath = it.next() ?? ""
    default: break
    }
  }
}

// MARK: - State (main thread only)

var stopped = false
var paused = false
var confirming = false
var lastActionAt = Date.distantPast
var lastEscAt = Date.distantPast
var screenH: CGFloat { CGDisplayBounds(CGMainDisplayID()).height }

func cocoaY(_ y: CGFloat) -> CGFloat { screenH - y }

// MARK: - Pointer overlay
// A clear window over the whole screen that lets every click through. The pointer is a layer in it, so
// macOS itself moves it, at the full speed of the screen, even while this app is busy.

func drawArrow() {
  if let img = pointerImagePath.isEmpty ? nil : NSImage(contentsOfFile: pointerImagePath) {
    img.draw(in: NSRect(x: 0, y: 0, width: 44, height: 44), from: .zero, operation: .sourceOver, fraction: 1, respectFlipped: true, hints: nil)
    return
  }
  // An arrow with a round badge: the default look. Change it with "pointerImage" in config.json.
  let p = NSBezierPath()
  p.move(to: NSPoint(x: 2, y: 2)); p.line(to: NSPoint(x: 10, y: 24)); p.line(to: NSPoint(x: 13, y: 15))
  p.line(to: NSPoint(x: 22, y: 12)); p.close()
  NSColor.white.setFill(); p.fill()
  NSColor.black.setStroke(); p.lineWidth = 1.5; p.stroke()
  NSColor(calibratedRed: 0.06, green: 0.30, blue: 0.46, alpha: 1).setFill()
  NSBezierPath(ovalIn: NSRect(x: 16, y: 16, width: 24, height: 24)).fill()
  let initial = String(pointerName.prefix(1)).uppercased() as NSString
  initial.draw(at: NSPoint(x: 23.5, y: 19), withAttributes: [.font: NSFont.boldSystemFont(ofSize: 13), .foregroundColor: NSColor.white])
}

final class Pointer {
  let window = NSWindow(contentRect: .zero, styleMask: .borderless, backing: .buffered, defer: false)
  private let glide = CALayer(), arrow = CALayer(), tag = CALayer(), ring = CAShapeLayer()
  private var target = CGPoint(x: -1, y: -1), landsAt = 0.0

  init() {
    window.isOpaque = false; window.backgroundColor = .clear; window.hasShadow = false
    window.level = .screenSaver; window.ignoresMouseEvents = true
    window.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenAuxiliary]
    let view = NSView(), root = CALayer()
    view.layer = root; view.wantsLayer = true; window.contentView = view
    // The tip of the arrow is the anchor, so it is also what the arrow leans around.
    arrow.bounds = CGRect(x: 0, y: 0, width: 44, height: 44)
    arrow.anchorPoint = CGPoint(x: 2.0 / 44, y: 1 - 2.0 / 44)
    ring.path = CGPath(ellipseIn: CGRect(x: -16, y: -16, width: 32, height: 32), transform: nil)
    ring.fillColor = nil; ring.lineWidth = 3; ring.opacity = 0
    ring.strokeColor = CGColor(red: 0.06, green: 0.30, blue: 0.46, alpha: 1)
    tag.anchorPoint = CGPoint(x: 0, y: 1); tag.position = CGPoint(x: 42, y: -28)
    root.addSublayer(ring); root.addSublayer(glide); glide.addSublayer(arrow); glide.addSublayer(tag)
    fit()
    NotificationCenter.default.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { [weak self] _ in self?.fit() }
  }

  private func fit() {
    window.setFrame(CGRect(origin: .zero, size: CGDisplayBounds(CGMainDisplayID()).size), display: true)
    let scale = window.backingScaleFactor
    let art = NSImage(size: NSSize(width: 44, height: 44), flipped: true) { _ in drawArrow(); return true }
    atOnce { arrow.contentsScale = scale; tag.contentsScale = scale; arrow.contents = art.layerContents(forContentsScale: scale) }
  }

  private func atOnce(_ change: () -> Void) {
    CATransaction.begin(); CATransaction.setDisableActions(true); change(); CATransaction.commit()
  }

  func say(_ words: String) {
    let attrs: [NSAttributedString.Key: Any] = [.font: NSFont.systemFont(ofSize: 12, weight: .medium), .foregroundColor: NSColor.white]
    let s = words as NSString, size = s.size(withAttributes: attrs)
    let box = NSSize(width: ceil(size.width) + 14, height: ceil(size.height) + 6)
    atOnce {
      arrow.opacity = stopped || paused ? 0.4 : 1
      tag.isHidden = words.isEmpty
      if words.isEmpty { return }
      let art = NSImage(size: box, flipped: true) { r in
        NSColor(calibratedWhite: 0.08, alpha: 0.92).setFill()
        NSBezierPath(roundedRect: r, xRadius: 7, yRadius: 7).fill()
        s.draw(at: NSPoint(x: 7, y: 3), withAttributes: attrs)
        return true
      }
      tag.bounds = CGRect(origin: .zero, size: box)
      tag.contents = art.layerContents(forContentsScale: tag.contentsScale)
    }
  }

  // Glides there and returns how long until it is close enough to act, in seconds.
  func go(x: CGFloat, y: CGFloat) -> Double {
    let to = CGPoint(x: x, y: cocoaY(y)), now = CACurrentMediaTime()
    if to == target { return max(0, landsAt - now) }
    let from = glide.presentation()?.position ?? glide.position
    target = to; landsAt = now
    atOnce { glide.position = to }
    glide.removeAnimation(forKey: "glide"); arrow.removeAnimation(forKey: "lean")
    let far = hypot(to.x - from.x, to.y - from.y)
    if !window.isVisible { window.orderFrontRegardless(); return 0 }
    if far < 3 || NSWorkspace.shared.accessibilityDisplayShouldReduceMotion { return 0 }

    // A hand moves in a slight arc, slows down as it arrives, and takes a little longer to go further.
    let time = min(0.42, 0.20 + Double(far) / 4000), lift = min(far * 0.12, 60)
    var side = CGPoint(x: -(to.y - from.y) / far, y: (to.x - from.x) / far)
    if side.y < 0 { side = CGPoint(x: -side.x, y: -side.y) }
    let path = CGMutablePath()
    path.move(to: from)
    path.addQuadCurve(to: to, control: CGPoint(x: (from.x + to.x) / 2 + side.x * lift, y: (from.y + to.y) / 2 + side.y * lift))
    let move = CAKeyframeAnimation(keyPath: "position")
    move.path = path; move.calculationMode = .paced; move.duration = time
    move.timingFunction = CAMediaTimingFunction(controlPoints: 0.35, 0, 0.15, 1)
    let lean = CAKeyframeAnimation(keyPath: "transform.rotation.z")
    lean.values = [0, -Double(max(-1, min(1, (to.x - from.x) / 300))) * 0.16, 0]; lean.duration = time
    lean.timingFunctions = [CAMediaTimingFunction(name: .easeOut), CAMediaTimingFunction(name: .easeInEaseOut)]
    glide.add(move, forKey: "glide"); arrow.add(lean, forKey: "lean")
    let ready = time * 0.75 // by now it is within a few points of the end
    landsAt = now + ready
    return ready
  }

  func tap() {
    if NSWorkspace.shared.accessibilityDisplayShouldReduceMotion { return }
    atOnce { ring.position = target }
    let grow = CABasicAnimation(keyPath: "transform.scale"); grow.fromValue = 0.3; grow.toValue = 1.25
    let fade = CABasicAnimation(keyPath: "opacity"); fade.fromValue = 0.9; fade.toValue = 0
    let both = CAAnimationGroup(); both.animations = [grow, fade]; both.duration = 0.45
    both.timingFunction = CAMediaTimingFunction(name: .easeOut)
    ring.add(both, forKey: "tap")
  }
}
let pointer = Pointer()
var overlay: NSWindow { pointer.window }

func showPointer(x: CGFloat, y: CGFloat, label: String) -> Double {
  pointer.say(label)
  return pointer.go(x: x, y: y)
}

func setPointerLabel(_ s: String) { pointer.say(s) }

// MARK: - Seeing

// Same rule as appIn() in gate.mjs: "1Password" also covers "1Password 7".
func isOffLimits(_ name: String?, _ list: [String]) -> Bool {
  guard let n = name?.lowercased() else { return false }
  return list.contains { let a = $0.lowercased(); return !a.isEmpty && (n == a || n.hasPrefix(a + " ")) }
}

// The windows that may be in the picture, leaving out every window of an off-limits app,
// even one that sits behind other windows.
func windowsToShow(_ below: CGWindowID?, hide: [String]) throws -> (ids: [CGWindowID], hidden: Int) {
  guard let list = CGWindowListCopyWindowInfo(below == nil ? .optionOnScreenOnly : .optionOnScreenBelowWindow, below ?? kCGNullWindowID) as? [[String: Any]] else { throw HelperError("Could not list the windows, so no picture was taken") }
  var ids: [CGWindowID] = [], hidden = 0
  for w in list {
    guard let num = (w[kCGWindowNumber as String] as? NSNumber)?.uint32Value else { continue }
    let pid = (w[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value ?? 0
    let owner = w[kCGWindowOwnerName as String] as? String
    if isOffLimits(owner, hide) || isOffLimits(NSRunningApplication(processIdentifier: pid)?.localizedName, hide) { hidden += 1 } else { ids.append(num) }
  }
  return (ids, hidden)
}

func picture(of ids: [CGWindowID], bounds: CGRect) -> CGImage? {
  if ids.isEmpty { return nil } // macOS treats an empty list as "everything", which would show the hidden windows
  var ptrs: [UnsafeRawPointer?] = ids.map { UnsafeRawPointer(bitPattern: UInt($0)) }
  guard let arr = CFArrayCreate(nil, &ptrs, ptrs.count, nil) else { return nil }
  return CGImage(windowListFromArrayScreenBounds: bounds, windowArray: arr, imageOption: .nominalResolution)
}

// JPEG is about a quarter the size of PNG here, so it reaches the assistant sooner.
func screenshot(maxWidth: Int, hide: [String], below: CGWindowID?) throws -> [String: Any] {
  if !CGPreflightScreenCaptureAccess() {
    CGRequestScreenCaptureAccess()
    throw HelperError("Screen Recording is not allowed yet. The person turns it on for Old Hands in System Settings > Privacy & Security > Screen Recording, then restarts Old Hands.")
  }
  let bounds = CGDisplayBounds(CGMainDisplayID())
  // Everything below our own pointer, so the AI never sees the pointer or the OK card.
  let show = try windowsToShow(below, hide: hide)
  guard let img = picture(of: show.ids, bounds: bounds) else { throw HelperError("Could not capture the screen") }
  let targetW = min(CGFloat(maxWidth), bounds.width)
  let scale = bounds.width / targetW
  let w = Int(targetW.rounded()), h = Int((bounds.height / scale).rounded())
  guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                            space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { throw HelperError("No drawing context") }
  ctx.interpolationQuality = .high
  ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
  guard let small = ctx.makeImage(), let jpeg = NSBitmapImageRep(cgImage: small).representation(using: .jpeg, properties: [.compressionFactor: 0.75]) else { throw HelperError("Could not encode the picture") }
  return ["image": jpeg.base64EncodedString(), "mimeType": "image/jpeg", "width": w, "height": h, "scale": Double(scale), "hidden": show.hidden]
}

// Waits until the screen holds still, instead of guessing how long an app needs. `react` is how long to wait
// for a first change, `quiet` how long nothing may change, `most` when to stop waiting. Seconds.
func waitForStill(react: Double, quiet: Double, most: Double, hide: [String], below: CGWindowID?) throws {
  let bounds = CGDisplayBounds(CGMainDisplayID()), w = Int(bounds.width / 8), h = Int(bounds.height / 8)
  // A small gray copy is enough to see change, and it never leaves this function.
  func glance() throws -> [UInt8] {
    var px = [UInt8](repeating: 0, count: w * h)
    guard let img = picture(of: try windowsToShow(below, hide: hide).ids, bounds: bounds) else { return px }
    px.withUnsafeMutableBytes {
      let ctx = CGContext(data: $0.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)
      ctx?.interpolationQuality = .low
      ctx?.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
    }
    return px
  }
  let start = CACurrentMediaTime()
  var last = try glance(), moved = false, since = start
  while true {
    usleep(25_000)
    let next = try glance(), now = CACurrentMediaTime()
    var different = 0
    for i in 0..<next.count where abs(Int(next[i]) - Int(last[i])) > 12 { different += 1 }
    if different > 8 { moved = true; since = now; last = next } // fewer than that is a blinking cursor
    if now - start >= most || (now - since >= quiet && (moved || now - start >= react)) { return }
  }
}

func attr(_ el: AXUIElement, _ name: String) -> String? {
  var v: CFTypeRef?
  guard AXUIElementCopyAttributeValue(el, name as CFString, &v) == .success, let val = v else { return nil }
  if let s = val as? String { return s.isEmpty ? nil : String(s.prefix(200)) }
  if let n = val as? NSNumber { return n.stringValue }
  return nil
}

func describe(_ el: AXUIElement) -> [String: Any]? {
  var pid: pid_t = 0
  AXUIElementGetPid(el, &pid)
  if pid == getpid() { return nil } // our own pointer or card
  var d: [String: Any] = [:]
  for (k, a) in [("role", kAXRoleAttribute), ("subrole", kAXSubroleAttribute), ("title", kAXTitleAttribute),
                 ("description", kAXDescriptionAttribute), ("help", kAXHelpAttribute)] {
    if let s = attr(el, a) { d[k] = s }
  }
  if d["subrole"] as? String != "AXSecureTextField", let v = attr(el, kAXValueAttribute) { d["value"] = String(v.prefix(80)) }
  if let n = attr(el, kAXNumberOfCharactersAttribute).flatMap(Int.init) { d["characters"] = n } // to see whether typing arrived
  var parent: CFTypeRef?
  if AXUIElementCopyAttributeValue(el, kAXParentAttribute as CFString, &parent) == .success, let p = parent {
    let pe = p as! AXUIElement
    if let t = attr(pe, kAXTitleAttribute) ?? attr(pe, kAXDescriptionAttribute) { d["parentTitle"] = t }
    if let r = attr(pe, kAXRoleAttribute) { d["parentRole"] = r }
  }
  if let app = NSRunningApplication(processIdentifier: pid)?.localizedName { d["app"] = app }
  return d
}

// Apps built with Electron (Slack, Discord and many more) name nothing on their screens until something
// asks, as screen readers do. Without names, the gate has to ask the person about every click.
var askedForNames = Set<pid_t>()
func askForNames(_ app: NSRunningApplication?) {
  guard let pid = app?.processIdentifier, pid != getpid(), AXIsProcessTrusted(), askedForNames.insert(pid).inserted else { return }
  AXUIElementSetAttributeValue(AXUIElementCreateApplication(pid), "AXManualAccessibility" as CFString, kCFBooleanTrue)
}

func elementAt(x: CGFloat, y: CGFloat) -> [String: Any]? {
  var el: AXUIElement?
  guard AXUIElementCopyElementAtPosition(AXUIElementCreateSystemWide(), Float(x), Float(y), &el) == .success, let e = el else { return nil }
  guard let d = describe(e) else { return nil }
  if hasName(e) || !["AXGroup", "AXUnknown", "AXSplitGroup"].contains(d["role"] as? String ?? "") { return d }
  let p = CGPoint(x: x, y: y)
  return (nameInside(e, p) ?? tabBeside(e, p)).flatMap(describe) ?? d
}

// Browsers can put an empty box over their row of tabs, so the tab is beside the box, not in it. Only a real tab
// counts here, and never inside a web page, where an empty box over a button may be hiding something.
func tabBeside(_ box: AXUIElement, _ p: CGPoint) -> AXUIElement? {
  var up: [AXUIElement] = [], at = box
  while up.count < 40 {
    var v: CFTypeRef?
    guard AXUIElementCopyAttributeValue(at, kAXParentAttribute as CFString, &v) == .success, let next = v else { break }
    at = next as! AXUIElement
    if attr(at, kAXRoleAttribute) == "AXWebArea" { return nil }
    up.append(at)
  }
  for e in up.prefix(3) {
    if let found = nameInside(e, p) { return attr(found, kAXSubroleAttribute) == "AXTabButton" ? found : nil }
  }
  return nil
}

func hasName(_ e: AXUIElement) -> Bool {
  [kAXTitleAttribute, kAXDescriptionAttribute, kAXValueAttribute, kAXHelpAttribute].contains { attr(e, $0) != nil }
}

// Some apps answer with an empty box around the real thing: browsers do it for their tabs. So look inside the box
// for what is at that point. Two different answers, or too much to look through, count as no answer.
func nameInside(_ box: AXUIElement, _ p: CGPoint) -> AXUIElement? {
  let presses: Set<String> = ["AXButton", "AXRadioButton", "AXCheckBox", "AXMenuItem", "AXMenuButton", "AXPopUpButton", "AXLink"]
  let end = Date().addingTimeInterval(0.4)
  var left = 400, gaveUp = false
  func role(_ e: AXUIElement) -> String { attr(e, kAXRoleAttribute) ?? "" }
  func find(_ e: AXUIElement, _ depth: Int) -> [AXUIElement] {
    var v: CFTypeRef?
    guard AXUIElementCopyAttributeValue(e, kAXChildrenAttribute as CFString, &v) == .success, let kids = v as? [AXUIElement] else { return [] }
    var found: [AXUIElement] = []
    for k in kids {
      left -= 1
      if left < 0 || depth > 20 || Date() > end { gaveUp = true; return [] }
      var f: CFTypeRef?, r = CGRect.zero
      guard AXUIElementCopyAttributeValue(k, "AXFrame" as CFString, &f) == .success, let fv = f, AXValueGetValue(fv as! AXValue, .cgRect, &r), r.contains(p) else { continue }
      let below = find(k, depth + 1)
      if presses.contains(role(k)) && hasName(k) && !below.contains(where: { presses.contains(role($0)) }) { found.append(k) }
      else if !below.isEmpty { found += below }
      else if hasName(k) { found.append(k) }
    }
    return found
  }
  let found = find(box, 0)
  return !gaveUp && found.count == 1 ? found[0] : nil
}

func focusedElement() -> [String: Any]? {
  var v: CFTypeRef?
  guard AXUIElementCopyAttributeValue(AXUIElementCreateSystemWide(), kAXFocusedUIElementAttribute as CFString, &v) == .success, let f = v else { return nil }
  return describe(f as! AXUIElement)
}

// MARK: - Hands
// Clicking and typing take a moment, so they run on their own queue. That leaves the main thread
// free to notice Esc Esc, or the person's hand on the mouse, in the middle of a long text.

let handsQueue = DispatchQueue(label: "hands")
let eyesQueue = DispatchQueue(label: "eyes") // pictures and names, which can take a moment too

// Call from the hands queue, between small pieces of work.
func checkStop() throws {
  if let why = DispatchQueue.main.sync(execute: { stopped ? "stopped" : paused ? "paused" : nil }) { throw HelperError(why) }
}

// A new event starts with whatever modifiers the last one had, so without this, text typed right after
// Cmd-N arrives as Cmd-A and a click becomes a Cmd-click. Every event says exactly what it means.
func post(_ e: CGEvent?, flags: CGEventFlags = []) {
  guard let e = e else { return }
  e.flags = flags
  e.setIntegerValueField(.eventSourceUserData, value: MAGIC)
  e.post(tap: .cghidEventTap)
}

func mustAct() throws {
  if stopped { throw HelperError("stopped") }
  if paused { throw HelperError("paused") }
  if confirming { throw HelperError("waiting for the person's OK") }
  if mode == "practice" { throw HelperError("practice mode") }
  if !AXIsProcessTrusted() { throw HelperError("Accessibility is not allowed yet. The person turns it on for Old Hands in System Settings > Privacy & Security > Accessibility.") }
  lastActionAt = Date()
}

func click(x: CGFloat, y: CGFloat, count: Int, right: Bool, after wait: Double) throws {
  if wait > 0 { usleep(UInt32(wait * 1_000_000)); try checkStop() } // the pointer gets there first
  DispatchQueue.main.async { pointer.tap() }
  let p = CGPoint(x: x, y: y)
  post(CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: p, mouseButton: .left))
  usleep(20_000)
  let (down, up, btn): (CGEventType, CGEventType, CGMouseButton) = right ? (.rightMouseDown, .rightMouseUp, .right) : (.leftMouseDown, .leftMouseUp, .left)
  for n in 1...max(1, min(count, 3)) {
    for t in [down, up] {
      let e = CGEvent(mouseEventSource: nil, mouseType: t, mouseCursorPosition: p, mouseButton: btn)
      e?.setIntegerValueField(.mouseEventClickState, value: Int64(n))
      post(e)
      usleep(30_000) // a real finger takes a moment too
    }
    usleep(40_000)
  }
}

// `soft` types new lines as Shift-Return, which makes a line in places where Return alone would send.
func typeText(_ text: String, soft: Bool) throws {
  let lines = text.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: CharacterSet(charactersIn: "\r\n"))
  let size = max(1, min(16, text.utf16.count / 24)) // short text flows in letter by letter, long text in bigger pieces
  for (n, line) in lines.enumerated() {
    if n > 0 { try checkStop(); pressKey(code: 36, flags: soft ? .maskShift : []); usleep(12_000) }
    let units = Array(line.utf16)
    var i = 0
    while i < units.count {
      try checkStop()
      var end = min(i + size, units.count)
      if end < units.count && UTF16.isLeadSurrogate(units[end - 1]) { end += 1 } // never cut an emoji in half
      let chunk = Array(units[i..<end])
      for down in [true, false] {
        let e = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: down)
        chunk.withUnsafeBufferPointer { e?.keyboardSetUnicodeString(stringLength: chunk.count, unicodeString: $0.baseAddress!) }
        post(e)
      }
      i = end
      usleep(12_000)
    }
  }
}

// Where the keys sit on a US keyboard. Keep the names in step with gate.mjs.
let KEYS: [String: CGKeyCode] = [
  "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11, "q": 12, "w": 13, "e": 14,
  "r": 15, "y": 16, "t": 17, "1": 18, "2": 19, "3": 20, "4": 21, "6": 22, "5": 23, "=": 24, "9": 25, "7": 26, "-": 27,
  "8": 28, "0": 29, "]": 30, "o": 31, "u": 32, "[": 33, "i": 34, "p": 35, "l": 37, "j": 38, "'": 39, "k": 40, ";": 41,
  "\\": 42, ",": 43, "/": 44, "n": 45, "m": 46, ".": 47, "`": 50,
  "return": 36, "tab": 48, "space": 49, "delete": 51, "escape": 53,
  "forwarddelete": 117, "home": 115, "end": 119, "pageup": 116, "pagedown": 121,
  "left": 123, "right": 124, "down": 125, "up": 126,
  "f1": 122, "f2": 120, "f3": 99, "f4": 118, "f5": 96, "f6": 97, "f7": 98, "f8": 100, "f9": 101, "f10": 109, "f11": 103, "f12": 111]

// Letters move on other keyboards: Cmd with the US "a" key is Cmd-Q on a French one. So ask the
// keyboard in use where a character sits.
func keyCode(_ name: String) -> CGKeyCode? {
  guard name.count == 1, let src = TISCopyCurrentKeyboardLayoutInputSource()?.takeRetainedValue(),
        let raw = TISGetInputSourceProperty(src, kTISPropertyUnicodeKeyLayoutData) else { return KEYS[name] }
  let data = Unmanaged<CFData>.fromOpaque(raw).takeUnretainedValue() as Data
  return data.withUnsafeBytes { buf -> CGKeyCode? in
    guard let layout = buf.bindMemory(to: UCKeyboardLayout.self).baseAddress else { return nil }
    for code in UInt16(0)..<51 { // the main block; the number pad comes later
      var dead: UInt32 = 0, len = 0, chars = [UniChar](repeating: 0, count: 4)
      let r = UCKeyTranslate(layout, code, UInt16(kUCKeyActionDown), 0, UInt32(LMGetKbdType()), OptionBits(kUCKeyTranslateNoDeadKeysMask), &dead, 4, &len, &chars)
      if r == noErr, len > 0, String(utf16CodeUnits: chars, count: len).lowercased() == name { return CGKeyCode(code) }
    }
    return nil
  }
}

func pressKey(code: CGKeyCode, flags: CGEventFlags) {
  for down in [true, false] {
    post(CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down), flags: down ? flags : [])
  }
}

// "cmd+shift+t" to a key and its modifiers. The gate has already made sure there is exactly one key.
func parse(_ combo: String) throws -> (CGKeyCode, CGEventFlags) {
  var flags: CGEventFlags = []
  var key: CGKeyCode?
  for part in combo.lowercased().split(separator: "+").map(String.init) {
    switch part {
    case "cmd": flags.insert(.maskCommand)
    case "alt": flags.insert(.maskAlternate)
    case "shift": flags.insert(.maskShift)
    case "ctrl": flags.insert(.maskControl)
    default:
      if key != nil { throw HelperError("More than one key in \(combo)") }
      key = keyCode(part)
      if key == nil { throw HelperError("This keyboard has no \"\(part)\" key to press") }
    }
  }
  guard let k = key else { throw HelperError("No key in \(combo)") }
  return (k, flags)
}

// Like two fingers on a trackpad: many small moves that start and end gently, not one jump.
func scroll(x: CGFloat, y: CGFloat, direction: String, amount: Int) throws {
  let at = CGPoint(x: x, y: y)
  post(CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: at, mouseButton: .left))
  let sign = direction == "up" || direction == "left" ? 1.0 : -1.0, sideways = direction == "left" || direction == "right"
  let total = Double(max(1, min(amount, 10))) * 60, time = 0.25 + total / 2000
  func move(_ pixels: Int32, phase: Int64) {
    let e = CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 2, wheel1: sideways ? 0 : pixels, wheel2: sideways ? pixels : 0, wheel3: 0)
    e?.location = at
    e?.setIntegerValueField(.scrollWheelEventIsContinuous, value: 1)
    e?.setIntegerValueField(.scrollWheelEventScrollPhase, value: phase)
    post(e)
  }
  move(0, phase: 1) // began
  defer { move(0, phase: 4) } // ended, also when the person stops it halfway
  let start = CACurrentMediaTime()
  var gone = 0.0
  while gone < total {
    usleep(8_000)
    try checkStop()
    let t = min(1, (CACurrentMediaTime() - start) / time), want = (total * t * t * (3 - 2 * t)).rounded()
    if want > gone { move(Int32(sign * (want - gone)), phase: 2) } // changed
    gone = want
  }
}

// MARK: - The OK card. Here only a real click or a real Option-Return counts. The server checks spoken words.

final class Card: NSObject {
  let panel: NSPanel
  let done: (Bool, String) -> Void
  var answered = false
  let note = NSTextField(labelWithString: "")
  let previousApp = NSWorkspace.shared.frontmostApplication

  init(title: String, detail: String, note words: String, timeout: Double, done: @escaping (Bool, String) -> Void) {
    self.done = done
    panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 420, height: 200), styleMask: [.titled, .nonactivatingPanel], backing: .buffered, defer: false)
    super.init()
    panel.title = "\(pointerName) needs your OK"
    panel.level = NSWindow.Level(rawValue: NSWindow.Level.screenSaver.rawValue + 1)
    panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
    let t = NSTextField(wrappingLabelWithString: title); t.font = .boldSystemFont(ofSize: 14)
    let d = NSTextField(wrappingLabelWithString: detail); d.font = .systemFont(ofSize: 12)
    note.stringValue = words
    note.font = .systemFont(ofSize: 11); note.textColor = .secondaryLabelColor
    let yes = NSButton(title: "Do it", target: self, action: #selector(yesClicked)); yes.keyEquivalent = "\r"; yes.keyEquivalentModifierMask = [.option]
    let no = NSButton(title: "Don't", target: self, action: #selector(noClicked)); no.keyEquivalent = "\u{1b}"
    let buttons = NSStackView(views: [no, yes]); buttons.spacing = 8
    let stack = NSStackView(views: [t, d, note, buttons]); stack.orientation = .vertical; stack.alignment = .leading; stack.spacing = 8
    stack.edgeInsets = NSEdgeInsets(top: 14, left: 16, bottom: 14, right: 16)
    panel.contentView = stack
    for v in [t, d] { v.preferredMaxLayoutWidth = 388 }
    stack.widthAnchor.constraint(equalToConstant: 420).isActive = true
    panel.setContentSize(stack.fittingSize)
    if let s = NSScreen.main { panel.setFrameOrigin(NSPoint(x: s.frame.midX - 210, y: s.visibleFrame.maxY - 40 - panel.frame.height)) }
    panel.makeKeyAndOrderFront(nil) // takes the keyboard without taking the front, so the app behind stays where it was
    DispatchQueue.main.asyncAfter(deadline: .now() + timeout) { [weak self] in self?.finish(false, "no answer in time") }
  }

  // A click from AppleScript, Accessibility or our own posted events arrives without a real
  // hardware event behind it. Those are refused.
  func physical() -> Bool {
    guard let e = NSApp.currentEvent, let cg = e.cgEvent else { return false }
    guard [.leftMouseUp, .leftMouseDown, .keyDown, .keyUp].contains(e.type) else { return false }
    return cg.getIntegerValueField(.eventSourceUserData) != MAGIC && cg.getIntegerValueField(.eventSourceStateID) == HID_STATE
  }
  @objc func yesClicked() {
    if physical() { finish(true, "click") } else { note.stringValue = "That didn't come from your own mouse or keyboard. Please click it yourself." }
  }
  @objc func noClicked() { finish(false, "declined") }
  func finish(_ yes: Bool, _ how: String) {
    if answered { return }
    answered = true; confirming = false
    lastActionAt = .distantPast // moving the mouse away after "Do it" must not pause the action it just allowed
    panel.orderOut(nil)
    if NSApp.isActive { previousApp?.activate(options: [.activateIgnoringOtherApps]) }
    done(yes, how)
  }
}
var openCard: Card?

// MARK: - Watching the person

func watchPerson() {
  let mask: NSEvent.EventTypeMask = [.keyDown, .leftMouseDown, .rightMouseDown, .mouseMoved, .scrollWheel]
  let handler: (NSEvent) -> Void = { e in
    guard let cg = e.cgEvent, cg.getIntegerValueField(.eventSourceUserData) != MAGIC else { return }
    if e.type == .keyDown && e.keyCode == 53 {
      if Date().timeIntervalSince(lastEscAt) < 1.0 { stopNow(); return }
      lastEscAt = Date()
    }
    // Only pause when the AI acted in the last 15 seconds; otherwise the Mac is simply yours.
    if !stopped && !paused && !confirming && Date().timeIntervalSince(lastActionAt) < 15 {
      if e.type == .mouseMoved && abs(e.deltaX) + abs(e.deltaY) < 6 { return }
      paused = true; setPointerLabel("Paused: you took over"); refreshMenu()
    }
  }
  NSEvent.addGlobalMonitorForEvents(matching: mask, handler: handler)
  NSEvent.addLocalMonitorForEvents(matching: [.keyDown]) { e in
    if e.keyCode == 53, e.cgEvent?.getIntegerValueField(.eventSourceUserData) != MAGIC {
      if Date().timeIntervalSince(lastEscAt) < 1.0 { stopNow() } else { lastEscAt = Date() }
    }
    return e
  }
}

func stopNow() {
  stopped = true; paused = false
  reply(["event": "stopped"]) // so the server never starts a fresh, unstopped helper by itself
  openCard?.finish(false, "stopped")
  setPointerLabel("Stopped. Hands off.")
  refreshMenu()
}

// MARK: - Menu bar

let statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
final class MenuTarget: NSObject {
  @objc func stop() { stopNow() }
  @objc func goOn() { stopped = false; paused = false; reply(["event": "resumed"]); setPointerLabel(""); refreshMenu() }
  @objc func togglePractice() { mode = (mode == "practice") ? "ask" : "practice"; refreshMenu() }
  @objc func quit() { reply(["event": "quit"]); NSApp.terminate(nil) }
}
let menuTarget = MenuTarget()

func refreshMenu() {
  let m = NSMenu()
  let state = stopped ? "Stopped" : paused ? "Paused" : mode == "practice" ? "Practice mode: points, never clicks" : "Working, asks before risky steps"
  m.addItem(withTitle: state, action: nil, keyEquivalent: "")
  m.addItem(.separator())
  let s = m.addItem(withTitle: "Stop now (Esc Esc)", action: #selector(MenuTarget.stop), keyEquivalent: ""); s.target = menuTarget
  if stopped || paused { let g = m.addItem(withTitle: "Go on", action: #selector(MenuTarget.goOn), keyEquivalent: ""); g.target = menuTarget }
  let p = m.addItem(withTitle: "Practice mode", action: #selector(MenuTarget.togglePractice), keyEquivalent: ""); p.target = menuTarget
  p.state = mode == "practice" ? .on : .off
  m.addItem(.separator())
  let q = m.addItem(withTitle: "Quit Old Hands", action: #selector(MenuTarget.quit), keyEquivalent: ""); q.target = menuTarget
  statusItem.menu = m
  if let b = statusItem.button {
    b.image = NSImage(systemSymbolName: stopped ? "hand.raised.slash" : "hand.raised", accessibilityDescription: "Old Hands")
    b.contentTintColor = stopped ? .systemRed : paused ? .systemOrange : nil
    if b.image == nil { b.title = stopped ? "Stopped" : "Hands" }
  }
}

// MARK: - Socket to the server

struct HelperError: Error { let msg: String; init(_ m: String) { msg = m } }
var sockFD: Int32 = -1

func reply(_ obj: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: obj) else { return }
  var bytes = [UInt8](data); bytes.append(10)
  var off = 0
  while off < bytes.count {
    let n = bytes[off...].withUnsafeBufferPointer { write(sockFD, $0.baseAddress, $0.count) }
    if n <= 0 { break }
    off += n
  }
}

func stateDict() -> [String: Any] {
  askForNames(NSWorkspace.shared.frontmostApplication)
  let b = CGDisplayBounds(CGMainDisplayID())
  return ["mode": mode, "stopped": stopped, "paused": paused, "confirming": confirming, "secureInput": IsSecureEventInputEnabled(),
          "frontApp": NSWorkspace.shared.frontmostApplication?.localizedName ?? "",
          "screen": ["w": b.width, "h": b.height]]
}

func handle(_ req: [String: Any]) {
  let id = req["id"] ?? 0
  func ok(_ extra: [String: Any] = [:]) { var r = extra; r["id"] = id; r["ok"] = true; reply(r) }
  func fail(_ m: String) { reply(["id": id, "ok": false, "error": m]) }
  // Checks first, on the main thread; then the work, on the hands queue; then the answer.
  func act(_ work: @escaping () throws -> Void) throws {
    try mustAct()
    handsQueue.async {
      var problem: String?
      do { try work() } catch let e as HelperError { problem = e.msg } catch { problem = "\(error)" }
      DispatchQueue.main.async { if let p = problem { fail(p) } else { ok() } }
    }
  }
  let hide = req["hide"] as? [String] ?? [], below = overlay.isVisible ? CGWindowID(overlay.windowNumber) : nil
  func see(_ work: @escaping () throws -> [String: Any]) {
    eyesQueue.async {
      do { let r = try work(); DispatchQueue.main.async { ok(r) } } catch {
        DispatchQueue.main.async { fail((error as? HelperError)?.msg ?? "\(error)") }
      }
    }
  }
  func seconds(_ key: String) -> Double { ((req[key] as? NSNumber)?.doubleValue ?? 0) / 1000 }
  let x = CGFloat((req["x"] as? NSNumber)?.doubleValue ?? 0), y = CGFloat((req["y"] as? NSNumber)?.doubleValue ?? 0)
  do {
    switch req["cmd"] as? String ?? "" {
    case "state": ok(stateDict())
    case "screenshot": 
      let maxWidth = (req["maxWidth"] as? Int) ?? 1280
      see { try screenshot(maxWidth: maxWidth, hide: hide, below: below) }
    case "still":
      let react = seconds("react"), quiet = seconds("quiet"), most = min(5, seconds("most"))
      see { try waitForStill(react: react, quiet: quiet, most: most, hide: hide, below: below); return [:] }
    case "elementAt": see { ["element": elementAt(x: x, y: y) ?? NSNull()] }
    case "focused": see { ["element": focusedElement() ?? NSNull()] }
    case "point": ok(["ms": Int(showPointer(x: x, y: y, label: req["label"] as? String ?? "") * 1000)])
    case "click":
      let count = req["count"] as? Int ?? 1, right = (req["button"] as? String) == "right"
      try mustAct()
      let wait = showPointer(x: x, y: y, label: "")
      try act { try click(x: x, y: y, count: count, right: right, after: wait) }
    case "type":
      if IsSecureEventInputEnabled() { fail("a password box has the keyboard"); return }
      let text = req["text"] as? String ?? ""
      let soft = req["soft"] as? Bool ?? false
      try act { try typeText(text, soft: soft) }
    case "key":
      let (code, flags) = try parse(req["keys"] as? String ?? "")
      try act { pressKey(code: code, flags: flags) }
    case "scroll":
      let direction = req["direction"] as? String ?? "down", amount = req["amount"] as? Int ?? 3
      try act { try scroll(x: x, y: y, direction: direction, amount: amount) }
    case "dismiss": openCard?.finish(false, "cancelled"); ok()
    case "resume":
      if stopped { fail("stopped; only the person can restart from the menu bar") } else { paused = false; setPointerLabel(""); refreshMenu(); ok() }
    case "confirm":
      if stopped || confirming { fail(stopped ? "stopped" : "another card is open"); return }
      confirming = true
      openCard = Card(title: req["title"] as? String ?? "OK?", detail: req["detail"] as? String ?? "",
                      note: req["note"] as? String ?? "Click Do it, or press Option-Return. A spoken yes doesn't count here.",
                      timeout: (req["timeoutSec"] as? NSNumber)?.doubleValue ?? 60) { yes, how in
        openCard = nil
        reply(["id": id, "ok": true, "yes": yes, "how": how])
      }
    default: fail("unknown command")
    }
  } catch let e as HelperError { fail(e.msg) } catch { fail("\(error)") }
}

func connectSocket() {
  guard !socketPath.isEmpty else { fputs("Old Hands helper: start it from the server (missing --socket)\n", stderr); exit(2) }
  sockFD = socket(AF_UNIX, SOCK_STREAM, 0)
  var addr = sockaddr_un()
  addr.sun_family = sa_family_t(AF_UNIX)
  let path = Array(socketPath.utf8CString)
  guard path.count <= MemoryLayout.size(ofValue: addr.sun_path) else { fputs("Old Hands helper: the socket path is too long\n", stderr); exit(2) }
  withUnsafeMutableBytes(of: &addr.sun_path) { raw in
    for (i, b) in path.enumerated() where i < raw.count { raw[i] = UInt8(bitPattern: b) }
  }
  let r = withUnsafePointer(to: &addr) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(sockFD, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) } }
  if r != 0 { fputs("Old Hands helper: cannot connect to \(socketPath)\n", stderr); exit(3) }
  Thread.detachNewThread {
    var pending = Data()
    var buf = [UInt8](repeating: 0, count: 65536)
    while true {
      let n = read(sockFD, &buf, buf.count)
      if n <= 0 { DispatchQueue.main.async { NSApp.terminate(nil) }; return }
      pending.append(contentsOf: buf[0..<n])
      while let nl = pending.firstIndex(of: 10) {
        let line = pending[pending.startIndex..<nl]
        pending = Data(pending[(nl + 1)...])
        if let obj = try? JSONSerialization.jsonObject(with: line) as? [String: Any] {
          DispatchQueue.main.async { handle(obj) }
        }
      }
    }
  }
}

// MARK: - Start

_ = AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary)
refreshMenu()
watchPerson()
connectSocket()
app.run()
