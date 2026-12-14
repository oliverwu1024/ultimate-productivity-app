package com.ultiq.app.audio

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MediaPlaybackGateTest {
    private var playing = false
    private var polls = 0
    private val gate = MediaPlaybackGate(
        isPlaying = { polls++; playing },
        graceMs = 45_000L,
        pollIntervalMs = 1_000L,
    )

    @Test
    fun `nothing playing never suppresses`() {
        assertFalse(gate.suppressSleepTalk(0L))
        assertFalse(gate.suppressSleepTalk(10_000L))
    }

    @Test
    fun `suppresses while playing and through the grace window only`() {
        playing = true
        assertTrue(gate.suppressSleepTalk(0L))
        playing = false
        assertTrue(gate.suppressSleepTalk(1_000L))   // stopped, inside grace
        assertTrue(gate.suppressSleepTalk(45_000L))  // grace edge
        assertFalse(gate.suppressSleepTalk(45_001L)) // grace over
    }

    @Test
    fun `playback resuming restarts the grace window`() {
        playing = true
        gate.suppressSleepTalk(0L)
        playing = false
        gate.suppressSleepTalk(30_000L)
        playing = true
        gate.suppressSleepTalk(40_000L)
        playing = false
        assertTrue(gate.suppressSleepTalk(80_000L))
        assertFalse(gate.suppressSleepTalk(85_001L))
    }

    @Test
    fun `polls the audio manager at most once per interval`() {
        repeat(5) { gate.suppressSleepTalk(500L + it * 100L) }
        assertEquals(1, polls)
        gate.suppressSleepTalk(1_500L)
        assertEquals(2, polls)
    }
}
