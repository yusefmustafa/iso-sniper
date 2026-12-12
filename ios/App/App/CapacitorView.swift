import SwiftUI
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        GameViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

/// The game's screen: edge swipes reach the game first (a second swipe goes to iOS), so thumbs on
/// the sticks don't trigger system gestures. (The status bar and home indicator are hidden by
/// Capacitor's SystemBars, see capacitor.config.ts.)
class GameViewController: CAPBridgeViewController {
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .all }

    override func viewDidLoad() {
        super.viewDidLoad()
        // The app is full screen already. The web view's element full screen (a page calling
        // requestFullscreen) crashed the app inside this SwiftUI host, so it is off.
        if #available(iOS 16.4, *) { webView?.configuration.preferences.isElementFullscreenEnabled = false }
    }
}
