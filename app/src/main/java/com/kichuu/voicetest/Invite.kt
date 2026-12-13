package com.kichuu.voicetest

import android.app.*
import android.content.Context
import android.content.Intent
import android.os.Build

fun showInvite(context: Context) {
    val manager = context.getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= 26) {
        manager.createNotificationChannel(
            NotificationChannel("invite", "Voice invites", NotificationManager.IMPORTANCE_HIGH)
        )
    }
    val openApp = PendingIntent.getActivity(
        context, 0,
        Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
    manager.notify(
        1,
        Notification.Builder(context, "invite")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("Minecraft voice chat invite")
            .setContentText("Tap to open the Main Voice Room")
            .setContentIntent(openApp)
            .setAutoCancel(true)
            .build()
    )
}
