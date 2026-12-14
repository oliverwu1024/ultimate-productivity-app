package com.ultiq.app.util.secure

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class SecureStoreMigrationTest {
    private class FakeStore(private val dropWrites: Boolean = false) : SecureKeyValue {
        val strings = mutableMapOf<String, String>()
        val flags = mutableMapOf<String, Boolean>()
        override fun getString(key: String) = strings[key]
        override fun putString(key: String, value: String) { if (!dropWrites) strings[key] = value }
        override fun putAll(values: Map<String, String>) { if (!dropWrites) strings.putAll(values) }
        override fun remove(vararg keys: String) { keys.forEach { strings.remove(it) } }
        override fun getFlag(key: String) = flags[key] ?: false
        override fun setFlag(key: String, value: Boolean) { flags[key] = value }
    }

    private class FakeLegacy(
        private val present: Boolean,
        private val values: Map<String, String> = emptyMap(),
        private val unreadable: Boolean = false,
    ) : LegacySource {
        var reads = 0
        override fun exists() = present
        override fun readStrings(): Map<String, String> {
            reads++
            if (unreadable) throw IllegalStateException("keystore key gone")
            return values
        }
    }

    private val migrated get() = SecureStoreMigration.MIGRATED_FLAG

    @Test
    fun `copies legacy values and marks the store migrated`() {
        val store = FakeStore()
        SecureStoreMigration.migrateIfNeeded(store, FakeLegacy(true, mapOf("db_passphrase_b64" to "abc", "legacy_db_dropped" to "true")))
        assertEquals("abc", store.getString("db_passphrase_b64"))
        assertEquals("true", store.getString("legacy_db_dropped"))
        assertTrue(store.getFlag(migrated))
    }

    @Test
    fun `fresh install with no legacy file just marks migrated`() {
        val store = FakeStore()
        val legacy = FakeLegacy(false)
        SecureStoreMigration.migrateIfNeeded(store, legacy)
        assertTrue(store.getFlag(migrated))
        assertEquals(0, legacy.reads)
        assertTrue(store.strings.isEmpty())
    }

    @Test
    fun `runs only once`() {
        val store = FakeStore()
        val legacy = FakeLegacy(true, mapOf("k" to "v"))
        SecureStoreMigration.migrateIfNeeded(store, legacy)
        SecureStoreMigration.migrateIfNeeded(store, legacy)
        assertEquals(1, legacy.reads)
    }

    @Test
    fun `never overwrites a value already in the new store`() {
        val store = FakeStore().apply { strings["jwt_token"] = "newer" }
        SecureStoreMigration.migrateIfNeeded(store, FakeLegacy(true, mapOf("jwt_token" to "older", "user_email" to "a@b.c")))
        assertEquals("newer", store.getString("jwt_token"))
        assertEquals("a@b.c", store.getString("user_email"))
    }

    @Test
    fun `unreadable legacy file fails loudly and is retried next time`() {
        val store = FakeStore()
        assertThrows(IllegalStateException::class.java) {
            SecureStoreMigration.migrateIfNeeded(store, FakeLegacy(true, unreadable = true))
        }
        assertFalse(store.getFlag(migrated))
        assertNull(store.getString("db_passphrase_b64"))
    }

    @Test
    fun `a write that did not persist is not recorded as migrated`() {
        val store = FakeStore(dropWrites = true)
        assertThrows(IllegalStateException::class.java) {
            SecureStoreMigration.migrateIfNeeded(store, FakeLegacy(true, mapOf("db_passphrase_b64" to "abc")))
        }
        assertFalse(store.getFlag(migrated))
    }
}
