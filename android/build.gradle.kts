plugins {
    id("com.android.application") version "8.9.2"
    id("org.jetbrains.kotlin.android") version "2.1.10"
}
android {
    namespace = "com.zerionx1.terminal"
    compileSdk = 35
    defaultConfig {
        applicationId = "com.zerionx1.terminal"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
    }
    sourceSets["main"].apply {
        manifest.srcFile("AndroidManifest.xml")
        java.setSrcDirs(listOf("src"))
        res.setSrcDirs(listOf("res"))
    }
}
dependencies {
    implementation("androidx.browser:browser:1.8.0")
    implementation("androidx.core:core:1.13.1")
}
