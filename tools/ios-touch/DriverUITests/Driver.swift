import XCTest

/// Drives the Snipefight app on the simulator with real touches, one command per line, read from
/// a file the CI script appends to (TOUCH_DIR/commands.txt; set via TEST_RUNNER_TOUCH_DIR).
/// After each command it appends "done <n> <result>" to TOUCH_DIR/done.txt.
///
///   tap X Y                 tap at a point, X/Y as fractions of the screen (landscape, 0..1)
///   text LABEL              tap the element whose label is LABEL (buttons and text in the web view)
///   drag X1 Y1 X2 Y2 SECS   press at 1, hold briefly, slide to 2 over SECS, lift
///   hold X Y SECS           press and hold
///   type TEXT               type into the focused field
///   home                    home button
///   activate                bring Snipefight back to the front
///   orient portrait|left|right
///   shot NAME               screenshot to TOUCH_DIR/NAME.png
///   exists LABEL            "yes"/"no"
///   quit                    end
final class Driver: XCTestCase {
    /// The game never stops animating, so XCUITest's "wait until the app is idle" before and after
    /// every tap would wait out its full timeout each time. Turn that wait off.
    static func skipQuiescence() {
        for name in ["XCUIApplicationProcess", "XCUIApplicationImpl"] {
            guard let cls = NSClassFromString(name) else { continue }
            var count: UInt32 = 0
            guard let methods = class_copyMethodList(cls, &count) else { continue }
            for i in 0..<Int(count) {
                let m = methods[i]
                let sel = NSStringFromSelector(method_getName(m))
                if sel.hasPrefix("waitForQuiescence") || sel.hasPrefix("_waitForQuiescence") {
                    let noop: @convention(block) (AnyObject) -> Void = { _ in }
                    method_setImplementation(m, imp_implementationWithBlock(noop))
                    print("touch driver: no idle wait for \(name).\(sel)")
                }
            }
            free(methods)
        }
    }

    func testDrive() throws {
        continueAfterFailure = true // one failed gesture (say, the app was not up) must not end the session
        Driver.skipQuiescence()
        let dir = ProcessInfo.processInfo.environment["TOUCH_DIR"] ?? "/tmp/touch"
        let cmds = URL(fileURLWithPath: dir).appendingPathComponent("commands.txt")
        let done = URL(fileURLWithPath: dir).appendingPathComponent("done.txt")
        let app = XCUIApplication(bundleIdentifier: "com.snipefight.app")
        var handled = 0
        func report(_ s: String) {
            let line = "done \(handled) \(s)\n"
            if let h = try? FileHandle(forWritingTo: done) { h.seekToEndOfFile(); h.write(line.data(using: .utf8)!); h.closeFile() }
            else { try? line.write(to: done, atomically: true, encoding: .utf8) }
        }
        func point(_ x: String, _ y: String) -> XCUICoordinate {
            app.coordinate(withNormalizedOffset: CGVector(dx: Double(x) ?? 0.5, dy: Double(y) ?? 0.5))
        }
        func find(_ label: String) -> XCUIElement {
            let q = NSPredicate(format: "label ==[c] %@ OR title ==[c] %@ OR value ==[c] %@", label, label, label)
            let any = app.descendants(matching: .any).matching(q)
            return any.firstMatch
        }
        while true {
            let text = (try? String(contentsOf: cmds, encoding: .utf8)) ?? ""
            let lines = text.split(separator: "\n", omittingEmptySubsequences: true).map(String.init)
            if handled >= lines.count { Thread.sleep(forTimeInterval: 0.2); continue }
            let parts = lines[handled].split(separator: " ", maxSplits: 1).map(String.init)
            let cmd = parts[0], rest = parts.count > 1 ? parts[1] : ""
            let a = rest.split(separator: " ").map(String.init)
            handled += 1
            var result = "ok"
            switch cmd {
            case "tap": point(a[0], a[1]).tap()
            case "text":
                let e = find(rest)
                if e.waitForExistence(timeout: 5) { e.tap() } else { result = "missing" }
            case "exists": result = find(rest).waitForExistence(timeout: 3) ? "yes" : "no"
            case "drag":
                let secs = Double(a[4]) ?? 1
                point(a[0], a[1]).press(forDuration: 0.15, thenDragTo: point(a[2], a[3]), withVelocity: .slow, thenHoldForDuration: secs)
            case "hold": point(a[0], a[1]).press(forDuration: Double(a[2]) ?? 1)
            case "type": app.typeText(rest)
            case "home": XCUIDevice.shared.press(.home)
            case "activate": app.activate()
            case "orient":
                XCUIDevice.shared.orientation = rest == "portrait" ? .portrait : rest == "left" ? .landscapeLeft : .landscapeRight
            case "shot":
                let png = XCUIScreen.main.screenshot().pngRepresentation
                try? png.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(rest).png"))
            case "quit": report("bye"); return
            default: result = "unknown"
            }
            report(result)
        }
    }
}
