import SwiftUI

// Only here because a UI test bundle needs a host app; the tests drive com.snipefight.app.
@main
struct HostApp: App {
    var body: some Scene { WindowGroup { Text("Snipefight touch driver") } }
}
