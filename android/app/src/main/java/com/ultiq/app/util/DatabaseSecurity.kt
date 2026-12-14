package com.ultiq.app.util

import android.content.Context
import android.util.Base64
import com.ultiq.app.util.secure.LegacyEncryptedPrefs
import com.ultiq.app.util.secure.SecureKeyValue
import com.ultiq.app.util.secure.SecureStore
import com.ultiq.app.util.secure.SecureStoreMigration
import java.io.File
import java.security.SecureRandom

/**
 * Owns the SQLCipher passphrase for the Room DB and the one-shot migration
 * that drops the legacy unencrypted database file from v1.7 installs.
 *
 * The passphrase is a 32-byte CSPRNG-generated value stored in [SecureStore]
 * (Tink AES-256-GCM, keyset wrapped by an Android Keystore key). It never
 * appears on disk in plaintext. Installs from before v2.23 had it in
 * EncryptedSharedPreferences; [openStore] copies it across once.
 */
object DatabaseSecurity {
    private const val PREFS_NAME = "db_security_v1"
    private const val KEY_PASSPHRASE = "db_passphrase_b64"
    private const val KEY_LEGACY_DROPPED = "legacy_db_dropped"
    private const val DB_NAME = "productivity_db"

    @Volatile
    private var cached: ByteArray? = null

    /**
     * Returns the SQLCipher passphrase for the Room DB, generating it on first
     * call. Bytes are cached in process memory for the app's lifetime — the
     * Keystore-backed disk store is only hit once per cold start.
     */
    fun getOrCreatePassphrase(context: Context): ByteArray {
        cached?.let { return it.copyOf() }
        synchronized(this) {
            cached?.let { return it.copyOf() }
            val store = openStore(context)
            val existing = store.getString(KEY_PASSPHRASE)
            val bytes = if (existing != null) {
                Base64.decode(existing, Base64.NO_WRAP)
            } else {
                val fresh = ByteArray(32).also { SecureRandom().nextBytes(it) }
                store.putString(KEY_PASSPHRASE, Base64.encodeToString(fresh, Base64.NO_WRAP))
                fresh
            }
            cached = bytes
            return bytes.copyOf()
        }
    }

    /**
     * One-shot migration for users upgrading from an installed v1.7 (which
     * had an unencrypted Room DB). On the first launch after upgrade, drop
     * the legacy database files so SQLCipher creates a fresh encrypted DB.
     * SyncManager will refetch from the backend on next login.
     */
    fun dropLegacyDbIfNeeded(context: Context) {
        val store = openStore(context)
        if (store.getString(KEY_LEGACY_DROPPED) == "true") return
        val dbDir = context.getDatabasePath(DB_NAME).parentFile ?: return
        listOf(
            File(dbDir, DB_NAME),
            File(dbDir, "$DB_NAME-shm"),
            File(dbDir, "$DB_NAME-wal"),
            File(dbDir, "$DB_NAME-journal"),
        ).forEach { f -> if (f.exists()) f.delete() }
        store.putString(KEY_LEGACY_DROPPED, "true")
    }

    @Volatile
    private var store: SecureKeyValue? = null

    private fun openStore(context: Context): SecureKeyValue =
        store ?: synchronized(this) {
            store ?: SecureStore.open(context, PREFS_NAME).also {
                SecureStoreMigration.migrateIfNeeded(it, LegacyEncryptedPrefs(context, PREFS_NAME))
                store = it
            }
        }
}
