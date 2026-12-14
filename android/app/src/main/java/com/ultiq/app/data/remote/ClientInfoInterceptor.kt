package com.ultiq.app.data.remote

import android.content.Context
import android.os.Build
import com.ultiq.app.BuildConfig
import okhttp3.Interceptor
import okhttp3.Response

/**
 * Tells the backend which build is calling, for the admin dashboard's
 * "who's on what" view: app version, where it was installed from (Play
 * Store = the AAB, vs the website APK), device model and Android version.
 * No identifiers beyond what the user's account already has.
 *
 * [init] runs once from [com.ultiq.app.UltiqApp.onCreate]; until then the
 * install source is simply omitted.
 */
object ClientInfo {
    @Volatile
    private var installSource: String? = null

    fun init(context: Context) {
        installSource = detectInstallSource(context.applicationContext)
    }

    private fun detectInstallSource(context: Context): String? = runCatching {
        val pm = context.packageManager
        val installer = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            pm.getInstallSourceInfo(context.packageName).installingPackageName
        } else {
            @Suppress("DEPRECATION")
            pm.getInstallerPackageName(context.packageName)
        }
        classifyInstaller(installer)
    }.getOrNull()

    /** "play" | "apk" | "other" — the only values the backend accepts. */
    fun classifyInstaller(installer: String?): String = when {
        installer == "com.android.vending" -> "play"
        // Sideloaded: the system package installer (any OEM's), adb, or no
        // recorded installer at all.
        installer == null ||
            installer.endsWith(".packageinstaller") ||
            installer == "com.android.shell" -> "apk"
        else -> "other"
    }

    /** Header values; kept ASCII so OkHttp never rejects them. */
    fun headers(): List<Pair<String, String>> = buildList {
        add("X-Ultiq-Client" to "android")
        add("X-Ultiq-App-Version" to "${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})")
        installSource?.let { add("X-Ultiq-Install-Source" to it) }
        add("X-Ultiq-Device" to ascii("${Build.MANUFACTURER.replaceFirstChar { it.uppercase() }} ${Build.MODEL}"))
        add("X-Ultiq-OS" to "Android ${ascii(Build.VERSION.RELEASE)} (API ${Build.VERSION.SDK_INT})")
    }

    private fun ascii(s: String): String =
        s.filter { it in ' '..'~' }.trim().take(64).ifEmpty { "unknown" }
}

class ClientInfoInterceptor : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val builder = chain.request().newBuilder()
        ClientInfo.headers().forEach { (k, v) -> builder.header(k, v) }
        return chain.proceed(builder.build())
    }
}
