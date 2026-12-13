package com.kichuu.voicetest

import android.app.*
import android.content.Context
import android.content.Intent

fun showInvite(context: Context) {
    val manager = context.getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(
        NotificationChannel("invite", "Voice invites", NotificationManager.IMPORTANCE_HIGH)
    )

    // Tapping the push opens the app. The player then sees the shared-room screen.
    val openApp = PendingIntent.getActivity(
        context,
        0,
        Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        },
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    manager.notify(
        1,
        Notification.Builder(context, "invite")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("Minecraft voice invite")
            .setContentText("Tap to open the Main Voice Room")
            .setContentIntent(openApp)
            .setAutoCancel(true)
            .build()
    )
}
