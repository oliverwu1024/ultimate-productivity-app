package com.ultiq.app.util.secure

/** What the migration needs from a store; lets it be unit-tested without the Keystore. */
interface SecureKeyValue {
    fun getString(key: String): String?
    fun putString(key: String, value: String)
    fun putAll(values: Map<String, String>)
    fun remove(vararg keys: String)
    fun getFlag(key: String): Boolean
    fun setFlag(key: String, value: Boolean)
}

/** A read-only view of the old EncryptedSharedPreferences file. */
interface LegacySource {
    /** True when the legacy file exists on disk (whether or not it's readable). */
    fun exists(): Boolean
    /** All string entries. Throws if the file exists but can't be decrypted. */
    fun readStrings(): Map<String, String>
}

object SecureStoreMigration {
    const val MIGRATED_FLAG = "__migrated_from_encrypted_prefs_v1"

    /**
     * Copy the legacy values into [target] once. Each value is read back and
     * compared before the store is marked migrated, so a failed write is
     * retried next launch rather than recorded as done. The legacy file is
     * left in place (removal is a later release, once installs have moved).
     *
     * If the legacy file exists but can't be read, the exception propagates:
     * carrying on would let callers mint a new DB passphrase and lock the
     * existing database for good.
     */
    fun migrateIfNeeded(target: SecureKeyValue, legacy: LegacySource) {
        if (target.getFlag(MIGRATED_FLAG)) return
        if (legacy.exists()) {
            val values = legacy.readStrings()
            // Values already written to the new store win (never overwrite newer data).
            val missing = values.filterKeys { target.getString(it) == null }
            if (missing.isNotEmpty()) target.putAll(missing)
            for ((k, v) in values) {
                check(target.getString(k) != null) { "secure store migration: $k not persisted" }
                if (k in missing) check(target.getString(k) == v) { "secure store migration: $k mismatch" }
            }
        }
        target.setFlag(MIGRATED_FLAG, true)
    }
}
