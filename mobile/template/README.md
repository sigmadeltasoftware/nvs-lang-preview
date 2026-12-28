# @NAME@

The first screen is a counter. Compose and SwiftUI display the same state and send Increment and Reset to the nvs core. Your application identifier is `@ID@`.

## Build

Run the command for your platform in this directory with nvs 0.3.0 on your PATH. Both builds check the mobile boundary and run the core and operations tests before binding. Find the reports in `.nvs/reports/`.

- **Android** — Run `./build android` with a JDK, Android SDK and NDK installed. The first run downloads Gradle and build dependencies. It publishes the two runtimes only to this app’s local build directories. Run `./build android --offline` once the caches are warm. To install on a test device, run `adb install android/app/build/outputs/apk/debug/app-debug.apk` and open @NAME@.
- **iOS** — On Apple Silicon with Xcode and an iOS simulator runtime, run `./build ios` before opening `ios/App.xcodeproj`. Select the App scheme and a simulator. Re-run the command after changing the core. Physical devices require a device slice and a signing team.

## Change the app

- The rules and their tests live in `core/`. Start with `nvs context core increment_counter`. Use `nvs test core --digest` while editing.
- Change the UI in `native/CounterScreen.kt` and `native/CounterScreen.swift`. The app entry points in `android/app/src/main/kotlin/MainActivity.kt` and `ios/App/Main.swift` own the bridge.
- Run `nvs mobile feature . Notes` to add another store with example actions. Choose your own business logic and connect its screen in both hosts. Add the new Swift file to the App target. Android already includes `native/` as a Kotlin source directory.
- Keep `platforms/` with the project. It contains the runtime sources, Gradle plugin, wrapper and license notices. Generated bindings are rebuilt from the core.

[Core notes](CORE.md) describe the files made by the underlying compiler. This project also includes native hosts supplied by the preview.
