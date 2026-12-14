package com.ultiq.app.data.remote

import org.junit.Assert.assertEquals
import org.junit.Test

class ClientInfoTest {
    @Test
    fun playStoreInstallerIsPlay() {
        assertEquals("play", ClientInfo.classifyInstaller("com.android.vending"))
    }

    @Test
    fun sideloadsAreApk() {
        assertEquals("apk", ClientInfo.classifyInstaller(null))
        assertEquals("apk", ClientInfo.classifyInstaller("com.google.android.packageinstaller"))
        assertEquals("apk", ClientInfo.classifyInstaller("com.samsung.android.packageinstaller"))
        assertEquals("apk", ClientInfo.classifyInstaller("com.android.shell"))
    }

    @Test
    fun otherStoresAreOther() {
        assertEquals("other", ClientInfo.classifyInstaller("com.sec.android.app.samsungapps"))
        assertEquals("other", ClientInfo.classifyInstaller("com.amazon.venezia"))
    }
}
