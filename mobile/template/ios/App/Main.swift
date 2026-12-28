import AppCore
import SwiftUI

@main
struct CounterApp: App {
    private let bridge = AppBridge(app: AppBridge.defaultSaveFile)

    var body: some Scene {
        WindowGroup {
            CounterScreen(
                value: bridge.counter.value,
                failed: bridge.counter.error != nil,
                onIncrement: { bridge.counter.increment() },
                onReset: { bridge.counter.reset() }
            )
        }
    }
}
