import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
    id("com.google.devtools.ksp")
    // §9.8 — Generates the Firebase init resources from google-services.json.
    // Must be listed AFTER com.android.application.
    id("com.google.gms.google-services")
}

val keystoreProps = Properties().apply {
    rootProject.file("keystore.properties").takeIf { it.exists() }
        ?.inputStream()?.use { load(it) }
}

android {
    namespace = "com.ultiq.app"
    // Compose 1.13 / material3 1.5 require compile SDK 37.1 (a minor SDK release).
    compileSdk {
        version = release(37) { minorApiLevel = 1 }
    }

    defaultConfig {
        applicationId = "com.ultiq.app"
        minSdk = 26
        targetSdk = 36
        versionCode = 152
        versionName = "2.22.13"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    // Ship only our locales (en + zh-Hans/zh-Hant). Without this, AndroidX/Material
    // bring ~90 locales, so library UI (pickers, dialogs) would show in e.g. French
    // while our own strings fall back to English. zh-rCN/rTW/rHK keep the library
    // strings for region-tagged Chinese devices.
    androidResources {
        localeFilters += listOf("en", "b+zh+Hans", "b+zh+Hant", "zh-rCN", "zh-rTW", "zh-rHK")
    }

    signingConfigs {
        create("release") {
            keystoreProps.getProperty("storeFile")?.let { storeFile = rootProject.file(it) }
            storePassword = keystoreProps.getProperty("storePassword")
            keyAlias = keystoreProps.getProperty("keyAlias")
            keyPassword = keystoreProps.getProperty("keyPassword")
        }
    }

    buildTypes {
        debug {
            // §dogfood — install side-by-side with the production APK.
            // Different applicationId = separate app on device with separate
            // data / token store / Room DB; the "Ultiq Debug" label makes the
            // two distinguishable in the launcher and in Settings → Apps.
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
            resValue("string", "app_name", "Ultiq Debug")
            buildConfigField("String", "API_BASE_URL", "\"http://192.168.1.119:8080/\"")
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            buildConfigField("String", "API_BASE_URL", "\"https://api.ultiqapp.com/\"")
            signingConfig = if (keystoreProps.isNotEmpty()) signingConfigs.getByName("release") else null
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }


    buildFeatures {
        compose = true
        buildConfig = true
        resValues = true
    }

    lint {
        // §13 (i18n) — promote catalog-integrity checks to errors so a missing
        // translation or a format-arg mismatch fails `:app:lintDebug` in CI.
        // HardcodedText/SetTextI18n stay at default severity: they scan View XML
        // + setText(), not Compose Text(), so they can't police Compose literals.
        baseline = file("lint-baseline.xml")
        checkReleaseBuilds = false
        error += listOf(
            "MissingTranslation",
            "ExtraTranslation",
            "StringFormatMatches",
            "StringFormatInvalid",
            "ImpliedQuantity",
        )
    }
}

dependencies {
    // Compose BOM
    val composeBom = platform("androidx.compose:compose-bom:2026.12.00")
    implementation(composeBom)
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    debugImplementation("androidx.compose.ui:ui-tooling")

    // Core
    implementation("androidx.core:core-ktx:1.19.1")
    implementation("androidx.activity:activity-compose:1.13.0")
    // §13 (i18n) — AppCompatDelegate.setApplicationLocales powers the in-app
    // language picker (per-app locales, backported below API 33). The three
    // activities extend AppCompatActivity; themes reparent to Theme.AppCompat.*.
    implementation("androidx.appcompat:appcompat:1.8.0")

    // Navigation
    implementation("androidx.navigation:navigation-compose:2.9.8")

    // Room
    implementation("androidx.room:room-runtime:2.8.5")
    implementation("androidx.room:room-ktx:2.8.5")
    ksp("androidx.room:room-compiler:2.8.5")

    // Retrofit
    implementation("com.squareup.retrofit2:retrofit:2.11.0")
    implementation("com.squareup.retrofit2:converter-gson:2.11.0")

    // OkHttp
    implementation("com.squareup.okhttp3:okhttp:5.5.1")
    implementation("com.squareup.okhttp3:logging-interceptor:5.5.1")
    implementation("com.squareup.okhttp3:okhttp-sse:5.5.1")

    // DataStore (still used by other prefs; auth tokens moved to EncryptedSharedPreferences)
    implementation("androidx.datastore:datastore-preferences:1.1.1")

    // Auth tokens + DB passphrase: Tink AEAD, keyset wrapped by an Android
    // Keystore key (util/secure/SecureStore.kt).
    implementation("com.google.crypto.tink:tink-android:1.24.0")
    // Deprecated; only util/secure/LegacyEncryptedPrefs.kt uses it, to read
    // pre-v2.23 data once. Remove with that file in a later release.
    implementation("androidx.security:security-crypto:1.1.0")

    // SQLCipher: encrypts the entire Room DB file at rest. Passphrase is stored
    // in SecureStore (Keystore-rooted), so it never lives in
    // plaintext on disk.
    implementation("net.zetetic:sqlcipher-android:4.20.0")
    implementation("androidx.sqlite:sqlite:2.7.0")

    // Lifecycle / ViewModel
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.11.1")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.11.1")
    implementation("androidx.lifecycle:lifecycle-process:2.11.1")

    // Coroutines
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")

    // WorkManager
    implementation("androidx.work:work-runtime-ktx:2.12.0")

    // Vico charting
    implementation("com.patrykandpatrick.vico:compose-m3:2.5.2")

    // CameraX — used by Phase 8 §8.9 photo dismiss mission.
    val cameraX = "1.6.1"
    implementation("androidx.camera:camera-core:$cameraX")
    implementation("androidx.camera:camera-camera2:$cameraX")
    implementation("androidx.camera:camera-lifecycle:$cameraX")
    implementation("androidx.camera:camera-view:$cameraX")
    // EXIF orientation for photos uploaded to the mission-photo library (API 26–27 path).
    implementation("androidx.exifinterface:exifinterface:1.4.2")

    // Firebase Cloud Messaging — §9.8 anomaly detection push channel. BoM
    // pins all Firebase artefact versions to one tested set; only request
    // the messaging library (we don't use Auth, Firestore, Crashlytics, etc).
    // BoM 34.x merged the `-ktx` Kotlin extensions into the main artefact,
    // so we depend on `firebase-messaging` (no -ktx suffix).
    implementation(platform("com.google.firebase:firebase-bom:35.3.0"))
    implementation("com.google.firebase:firebase-messaging")

    // Lets us `.await()` Firebase's Task<T> results inside suspend functions
    // (Firebase's Android APIs are Task-based; coroutines play-services adds
    // the bridge). Used by FcmTokenSyncer.
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-play-services:1.11.0")

    // §10 — MediaPipe Audio Classifier with bundled YAMNet model for on-device
    // snore + cough detection during sleep sessions. Audio never leaves the
    // phone; only labels + timestamps + confidences are persisted. Model file
    // `yamnet.tflite` must live at `app/src/main/assets/yamnet.tflite`.
    implementation("com.google.mediapipe:tasks-audio:0.10.35")

    // §8.9 (v2.18+) — MediaPipe Image Embedder with bundled MobileNet-V3-small
    // for the photo dismiss mission. Replaces the old DCT pHash: produces a
    // 1024-d feature vector per frame so two photos of the same scene match by
    // cosine similarity even across moderate angle / lighting changes. Same
    // version line as tasks-audio above; model `mobilenet_v3_small.tflite`
    // (~4 MB) lives at `app/src/main/assets/`. Imagery never leaves the phone.
    implementation("com.google.mediapipe:tasks-vision:0.10.35")

    testImplementation("junit:junit:4.13.2")
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}
