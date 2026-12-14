package com.ultiq.app.audio

import android.content.Context
import android.media.AudioManager

/**
 * Tells the classifier when the phone itself is (or just was) playing media.
 *
 * Sleep-talk rides on YAMNet's generic `Speech` class, so a bedtime story or
 * song played from this phone reads as the sleeper talking. The phone knows
 * its own output, so while media plays, and for [graceMs] after it stops
 * (tail of a track, gaps between tracks), sleep-talk is suppressed. Snore and
 * cough are never gated: playback doesn't read as either, and gating them
 * would break detection for people who run white noise all night.
 *
 * [isPlaying] is polled at most once per [pollIntervalMs] since classifier
 * results arrive about once a second.
 */
class MediaPlaybackGate(
    private val isPlaying: () -> Boolean,
    private val graceMs: Long = SleepAudioConfig.MEDIA_PLAYBACK_GRACE_MS,
    private val pollIntervalMs: Long = 1_000L,
) {
    private var lastPollAt = Long.MIN_VALUE
    private var lastPlayingAt = Long.MIN_VALUE

    /** True when sleep-talk at [nowMs] should be ignored. */
    fun suppressSleepTalk(nowMs: Long): Boolean {
        if (lastPollAt == Long.MIN_VALUE || nowMs - lastPollAt >= pollIntervalMs) {
            lastPollAt = nowMs
            if (isPlaying()) lastPlayingAt = nowMs
        }
        return lastPlayingAt != Long.MIN_VALUE && nowMs - lastPlayingAt <= graceMs
    }

    companion object {
        fun forDevice(context: Context): MediaPlaybackGate {
            val am = context.getSystemService(AudioManager::class.java)
            return MediaPlaybackGate(isPlaying = { am?.isMusicActive == true })
        }
    }
}
