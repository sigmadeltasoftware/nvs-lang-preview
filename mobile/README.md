# nvs-mobile for Android and iOS

The 0.3.0 compiler creates the shared core, operations, tests, mobile contract and example screens. The [starter](new) adds an Android Gradle project, an Xcode project and the platform runtimes. Both apps show a counter with Increment and Reset. The nvs core handles each action and owns the state.

## Create an app

[Install the compiler](../README.md#install) and use the preview repository’s `develop` branch. The starter was added after the `v0.3.0` tag. Run these commands from the repository root.

```sh
nvs --version
./mobile/new MyApp com.example.myapp
cd MyApp
```

Use a new folder name made of letters and digits, starting with a letter. Choose a lowercase package identifier for both platforms. To create the project elsewhere, invoke the script by its absolute path from the desired parent directory. You can move the finished folder out of this checkout. Keep its `platforms/` directory.

## Android

Install Android Studio and set `JAVA_HOME` and `ANDROID_HOME` for the terminal. The test build used JDK 21, Android SDK 37.1, NDK 28.2.13676358 and CMake 3.22.1. Gradle 9.8.1 comes through the wrapper. Its first run needs network access to populate build caches.

```sh
./build android
adb install android/app/build/outputs/apk/debug/app-debug.apk
```

Open MyApp on the connected test device. For Android Studio, build once from the terminal before opening `android/`. If the IDE cannot find nvs, set `nvs.executable` to the absolute path of the installed executable in your user Gradle properties. Use `./build android --offline` once the caches are populated.

## iOS simulator

On an Apple Silicon Mac with Xcode and an installed iOS simulator runtime, run the following before opening Xcode. The test build used Xcode 27.2.

```sh
./build ios
open ios/App.xcodeproj
```

Choose the App scheme and an iOS simulator, then press Run. The build creates the local Swift package in `ios/Generated/AppCore`. Repeat it when the nvs code changes. The starter builds for the arm64 simulator. A physical phone needs a device slice and a signing team.

## Develop the app

Run the inexpensive tests as you edit. Both platform builds also check the contract and run the tests. The full reports are in `.nvs/reports/`.

```sh
nvs context core increment_counter
nvs impact core increment_counter
nvs test core --digest
nvs mobile check core --boundary AppBridge
```

To add a feature, run `nvs mobile feature . Notes` in the app directory. This scaffolds another store, use cases, tests and example screens. Implement the feature’s behavior and connect its screen to the new store in each host. Android includes the Kotlin sources under `native/`. Add the new Swift file to the App target. Keep the existing bridge at the app or route level.

For an existing app, use `nvs mobile init` directly and integrate the shared core with your own host projects. See `nvs help mobile` and `nvs help bind`.

## What ships here

The platform archive contains the Gradle plugin and runtime trees from the 0.3.0 mobile SDK, plus license notices. The starter checks its SHA-256 digest before unpacking it. It uses your installed compiler. It requires no private repository, extra compiler download or Mirage runtime.

From the preview root, `sh mobile/test.sh android` and `sh mobile/test.sh ios` each create a temporary app, test refusal to overwrite it, add a second feature, run its tests and build the selected platform. Neither command installs the result on a device.
