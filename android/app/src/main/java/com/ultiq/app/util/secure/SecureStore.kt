package com.ultiq.app.util.secure

import android.content.Context
import android.content.SharedPreferences
import android.util.Base64
import androidx.core.content.edit
import com.google.crypto.tink.Aead
import com.google.crypto.tink.KeyTemplates
import com.google.crypto.tink.RegistryConfiguration
import com.google.crypto.tink.aead.AeadConfig
import com.google.crypto.tink.integration.android.AndroidKeysetManager

/**
 * Small encrypted key-value store: Tink AES-256-GCM, keyset wrapped by a key
 * in the Android Keystore. Replaces the deprecated EncryptedSharedPreferences.
 *
 * Values are encrypted with the entry's key name as associated data, so a
 * ciphertext copied onto another entry won't decrypt. Key names stay readable
 * (they're constants like "jwt_token"); only values are secret.
 *
 * Backed by plain [SharedPreferences] on purpose: many components construct
 * their own TokenManager, every read goes to the shared file, and DataStore
 * forbids more than one instance per file in a process.
 */
class SecureStore private constructor(
    private val prefs: SharedPreferences,
    private val aead: Aead,
) : SecureKeyValue {

    override fun getString(key: String): String? {
        val stored = prefs.getString(key, null) ?: return null
        val plain = aead.decrypt(Base64.decode(stored, Base64.NO_WRAP), key.toByteArray())
        return String(plain, Charsets.UTF_8)
    }

    // Writes are synchronous (commit) on purpose: the migration reads values
    // back right after writing them, and callers already run off the main thread.
    override fun putString(key: String, value: String) {
        prefs.edit(commit = true) { putString(key, encrypt(key, value)) }
    }

    override fun putAll(values: Map<String, String>) {
        prefs.edit(commit = true) { values.forEach { (k, v) -> putString(k, encrypt(k, v)) } }
    }

    override fun remove(vararg keys: String) {
        prefs.edit(commit = true) { keys.forEach { remove(it) } }
    }

    override fun getFlag(key: String): Boolean = prefs.getBoolean(key, false)

    override fun setFlag(key: String, value: Boolean) {
        prefs.edit(commit = true) { putBoolean(key, value) }
    }

    private fun encrypt(key: String, value: String): String =
        Base64.encodeToString(aead.encrypt(value.toByteArray(Charsets.UTF_8), key.toByteArray()), Base64.NO_WRAP)

    companion object {
        private const val MASTER_KEY_URI = "android-keystore://ultiq_secure_store_master_key"
        private const val KEYSET_NAME = "ultiq_secure_store_keyset"

        /** [name] picks the backing file (`secure_<name>.xml`) and its keyset. */
        fun open(context: Context, name: String): SecureStore {
            val app = context.applicationContext
            AeadConfig.register()
            val keysetPrefs = "secure_${name}_keyset"
            val aead = AndroidKeysetManager.Builder()
                .withSharedPref(app, KEYSET_NAME, keysetPrefs)
                .withKeyTemplate(KeyTemplates.get("AES256_GCM"))
                .withMasterKeyUri(MASTER_KEY_URI)
                .build()
                .keysetHandle
                .getPrimitive(RegistryConfiguration.get(), Aead::class.java)
            val prefs = app.getSharedPreferences("secure_$name", Context.MODE_PRIVATE)
            return SecureStore(prefs, aead)
        }
    }
}
