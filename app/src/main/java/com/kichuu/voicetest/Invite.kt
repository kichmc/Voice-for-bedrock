package com.kichuu.voicetest

import android.app.*
import android.content.Context
import android.content.Intent

fun showInvite(context: Context) {
    val manager = context.getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(
        NotificationChannel("invite", "Voice invites", NotificationManager.IMPORTANCE_HIGH)
    )
    val join = PendingIntent.getForegroundService(
        context, 0, Intent(context, MicService::class.java), PendingIntent.FLAG_IMMUTABLE
    )
    manager.notify(
        1,
        Notification.Builder(context, "invite")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("Join voice")
            .setContentText("Tap to turn the mic on")
            .setContentIntent(join)
            .setAutoCancel(true)
            .build()
    )
}
