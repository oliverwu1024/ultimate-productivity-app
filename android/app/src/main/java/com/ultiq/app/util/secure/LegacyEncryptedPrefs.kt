@file:Suppress("DEPRECATION")

package com.ultiq.app.util.secure

import android.content.Context
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import java.io.File

/**
 * Read-only access to a pre-v2.23 EncryptedSharedPreferences file, used only by
 * [SecureStoreMigration]. This is the last use of the deprecated
 * androidx.security:security-crypto; delete this file and the dependency once
 * every install has run the migration.
 */
class LegacyEncryptedPrefs(context: Context, private val fileName: String) : LegacySource {
    private val app = context.applicationContext

    override fun exists(): Boolean =
        File(app.applicationInfo.dataDir, "shared_prefs/$fileName.xml").exists()

    override fun readStrings(): Map<String, String> {
        val prefs = EncryptedSharedPreferences.create(
            app,
            fileName,
            MasterKey.Builder(app).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build(),
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
        return prefs.all.mapNotNull { (k, v) ->
            when (v) {
                is String -> k to v
                is Boolean -> k to v.toString()
                else -> null
            }
        }.toMap()
    }
}
