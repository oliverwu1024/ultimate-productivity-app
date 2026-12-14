package com.ultiq.app.util

import android.content.Context
import com.ultiq.app.util.secure.LegacyEncryptedPrefs
import com.ultiq.app.util.secure.SecureKeyValue
import com.ultiq.app.util.secure.SecureStore
import com.ultiq.app.util.secure.SecureStoreMigration
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.withContext
import java.io.File

/**
 * Auth credential store, backed by [SecureStore] (Tink AES-256-GCM, keyset
 * wrapped by an Android Keystore key). Installs from before v2.23 kept these
 * in EncryptedSharedPreferences; the first open copies them across.
 *
 * Public API still exposes [Flow] for compatibility with the existing
 * collectors / `firstOrNull()` callsites.
 */
class TokenManager(context: Context) {
    private val appContext = context.applicationContext

    private val prefs: SecureKeyValue by lazy { sharedStore(appContext) }

    init {
        // One-time cleanup of the legacy plaintext DataStore. Old tokens are
        // already invalidated server-side by the new JWT iss/aud requirement,
        // so we don't migrate values — just delete the file so a stale plaintext
        // JWT can't be lifted later via root/USB-debug.
        runCatching {
            val legacy = File(appContext.filesDir, "datastore/auth_prefs.preferences_pb")
            if (legacy.exists()) legacy.delete()
        }
    }

    // §multi-instance-fix (v2.13.6) — Every ViewModel + UltiqApp + SyncWorker
    // constructs its own TokenManager. The previous implementation cached
    // the current value in a per-instance MutableStateFlow initialised at
    // construction; AuthViewModel.saveToken() only updated its own instance,
    // so the syncManager constructed inside UltiqApp.wireRealtimeSync()
    // (with a separate TokenManager) kept reading `null` on the first
    // login. Sync silently 401'd → empty Room → empty Dashboard.
    //
    // Fix: read fresh from the secure store on every emission.
    // The underlying file is the shared source of truth, so any instance's
    // write becomes visible to every instance immediately. All current
    // callers use `first()` / `firstOrNull()` / `collectLatest` and only
    // need the present value, so we don't lose observability — and even
    // collectLatest fires once with the current value, which matches the
    // single-process usage (e.g. SettingsViewModel populating the email
    // field on first composition).
    fun getToken(): Flow<String?> = readFresh(KEY_TOKEN)
    fun getUserId(): Flow<String?> = readFresh(KEY_USER_ID)
    fun getEmail(): Flow<String?> = readFresh(KEY_EMAIL)
    /** Defaults to true so a missing/legacy key (pre-026 backend, or any
     *  session that hasn't refreshed /auth/me yet) doesn't lock the user
     *  out of the AI surface. AuthViewModel overwrites this on every
     *  login / register / checkAuth using the real /auth/me response. */
    fun getEmailVerified(): Flow<Boolean> = flow {
        emit(withContext(Dispatchers.IO) { prefs.getString(KEY_EMAIL_VERIFIED) != "false" })
    }

    suspend fun saveToken(token: String) = write(KEY_TOKEN, token)
    suspend fun saveUserId(userId: String) = write(KEY_USER_ID, userId)
    suspend fun saveEmail(email: String) = write(KEY_EMAIL, email)
    suspend fun saveEmailVerified(verified: Boolean) {
        withContext(Dispatchers.IO) {
            prefs.putString(KEY_EMAIL_VERIFIED, verified.toString())
        }
    }

    suspend fun clearToken() {
        withContext(Dispatchers.IO) {
            prefs.remove(KEY_TOKEN, KEY_USER_ID, KEY_EMAIL, KEY_EMAIL_VERIFIED)
        }
    }

    private fun readFresh(key: String): Flow<String?> = flow {
        emit(withContext(Dispatchers.IO) { prefs.getString(key) })
    }

    private suspend fun write(key: String, value: String) {
        withContext(Dispatchers.IO) {
            prefs.putString(key, value)
        }
    }

    companion object {
        private const val STORE_NAME = "auth_prefs_v2"

        // One store (and one migration) per process, shared by every instance.
        // Reads still hit the shared file each time, so instances stay in sync.
        @Volatile
        private var shared: SecureKeyValue? = null

        private fun sharedStore(context: Context): SecureKeyValue =
            shared ?: synchronized(this) {
                shared ?: SecureStore.open(context, STORE_NAME).also {
                    SecureStoreMigration.migrateIfNeeded(it, LegacyEncryptedPrefs(context, STORE_NAME))
                    shared = it
                }
            }

        private const val KEY_TOKEN = "jwt_token"
        private const val KEY_USER_ID = "user_id"
        private const val KEY_EMAIL = "user_email"
        private const val KEY_EMAIL_VERIFIED = "email_verified"
    }
}
