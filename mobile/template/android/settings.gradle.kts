pluginManagement {
    includeBuild("../platforms/gradle-plugin")
    repositories { google(); mavenCentral(); gradlePluginPortal() }
}
dependencyResolutionManagement {
    repositories {
        for (runtime in listOf("kotlin", "android")) {
            maven {
                url = uri("../platforms/runtime/$runtime/build/repo")
                content { includeGroup("be.sigmadelta.nvs") }
                metadataSources { gradleMetadata() }
            }
        }
        google()
        mavenCentral()
    }
}
rootProject.name = "@NAME@"
include(":app")
