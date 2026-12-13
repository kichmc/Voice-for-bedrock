package com.kichuu.voicetest

import android.app.*
import android.content.Intent
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

class HostTile : TileService() {

    // Runs when the quick panel shows the tile
    override fun onStartListening() = show(HostService.running)

    override fun onClick() {
        val host = Intent(this, HostService::class.java)
        if (HostService.running) {
            stopService(host)
            show(false)
            return
        }
        try {
            startForegroundService(host)
            show(true)
        } catch (e: Exception) {
            // If Android blocks the tile, a notification tap is allowed to start it
            offerNotification(host)
        }
    }

    private fun show(on: Boolean) {
        val tile = qsTile ?: return
        tile.state = if (on) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
        tile.updateTile()
    }

    private fun offerNotification(host: Intent) {
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(
            NotificationChannel("invite", "Voice invites", NotificationManager.IMPORTANCE_HIGH)
        )
        val start = PendingIntent.getForegroundService(this, 2, host, PendingIntent.FLAG_IMMUTABLE)
        manager.notify(
            4,
            Notification.Builder(this, "invite")
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setContentTitle("Tap to start voice host")
                .setContentIntent(start)
                .setAutoCancel(true)
                .build()
        )
    }
}
