plugins {
    id("com.android.application") version "9.5.3" apply false
    // AGP 9 compiles Kotlin itself (built-in Kotlin; the app module no longer
    // applies kotlin.android). Declaring KGP here only pins the Kotlin version
    // AGP uses; keep it equal to the Compose compiler plugin below.
    id("org.jetbrains.kotlin.android") version "2.4.21" apply false
    id("org.jetbrains.kotlin.plugin.compose") version "2.4.21" apply false
    id("com.google.devtools.ksp") version "2.3.15" apply false
    // §9.8 — Firebase Cloud Messaging needs the google-services plugin to
    // process `app/google-services.json` at build time (generates the Firebase
    // initializer resources). Declared `apply false` here; applied in app/.
    id("com.google.gms.google-services") version "4.6.0" apply false
}
