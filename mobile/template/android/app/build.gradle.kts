plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
    id("be.sigmadelta.nvs")
}

android {
    namespace = "@ID@"
    compileSdk { version = release(37) { minorApiLevel = 1 } }
    defaultConfig {
        applicationId = "@ID@"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"
    }
    sourceSets.getByName("main").kotlin.srcDir("../../native")
    buildFeatures { compose = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }

nvs {
    source.set(file("../../core"))
    boundary.set("AppBridge")
    nvsExecutable.set(providers.gradleProperty("nvs.executable").orElse("nvs"))
}

dependencies {
    implementation("be.sigmadelta.nvs:nvs-runtime-android:0.9.0")
    implementation(platform("androidx.compose:compose-bom:2026.12.00"))
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.13.0")
}
