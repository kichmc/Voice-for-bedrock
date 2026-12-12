package com.kichuu.voicetest

import android.annotation.SuppressLint
import android.app.*
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.*
import android.os.*
import kotlin.math.abs
import kotlin.math.max

class MicService : Service() {

    @Volatile private var running = false
    private var worker: Thread? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == "STOP") {
            stopSelf()
            return START_NOT_STICKY
        }
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel("mic", "Mic running", NotificationManager.IMPORTANCE_LOW)
        )
        // A foreground service must show its notification quickly
        if (Build.VERSION.SDK_INT >= 30) {
            startForeground(2, status("Starting mic..."), ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
        } else {
            startForeground(2, status("Starting mic..."))
        }
        if (!running) {
            running = true
            worker = Thread { listen() }.also { it.start() }
        }
        return START_NOT_STICKY
    }

    @SuppressLint("MissingPermission")
    private fun listen() {
        val rate = 16000
        val size = max(
            AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT),
            rate / 2
        )
        val recorder = AudioRecord(
            MediaRecorder.AudioSource.VOICE_COMMUNICATION, rate,
            AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, size * 2
        )
        val manager = getSystemService(NotificationManager::class.java)
        try {
            recorder.startRecording()
            val samples = ShortArray(rate / 2) // half a second of sound
            while (running) {
                val count = recorder.read(samples, 0, samples.size)
                if (count <= 0) break
                var loudest = 0
                for (i in 0 until count) loudest = max(loudest, abs(samples[i].toInt()))
                val percent = loudest * 100 / 32768
                if (running) manager.notify(2, status("Mic level: $percent%"))
            }
        } catch (e: Exception) {
            if (running) manager.notify(2, status("Mic error: ${e.message}"))
        } finally {
            recorder.release()
        }
    }

    private fun status(text: String): Notification {
        val stop = PendingIntent.getService(
            this, 1, Intent(this, MicService::class.java).setAction("STOP"),
            PendingIntent.FLAG_IMMUTABLE
        )
        val builder = Notification.Builder(this, "mic")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("Voice Test (tap to stop)")
            .setContentText(text)
            .setContentIntent(stop)
            .setOnlyAlertOnce(true)
        if (Build.VERSION.SDK_INT >= 31) {
            builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        }
        return builder.build()
    }

    override fun onDestroy() {
        running = false
        worker?.join(1000)
        getSystemService(NotificationManager::class.java).cancel(2)
        super.onDestroy()
    }
}
