package com.kichuu.voicetest

import android.Manifest
import android.app.*
import android.content.Intent
import android.content.pm.PackageManager
import android.os.*
import android.view.Gravity
import android.widget.*

class MainActivity : Activity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val allow = Button(this).apply {
            text = "1. Allow mic + notifications"
            setOnClickListener { askPermissions() }
        }
        val test = Button(this).apply {
            text = "2. Send invite in 10 seconds"
            setOnClickListener { scheduleInvite() }
        }
        setContentView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(48, 48, 48, 48)
            addView(allow)
            addView(test)
        })
    }

    private fun askPermissions() {
        val list = mutableListOf(Manifest.permission.RECORD_AUDIO)
        if (Build.VERSION.SDK_INT >= 33) list.add(Manifest.permission.POST_NOTIFICATIONS)
        requestPermissions(list.toTypedArray(), 1)
    }

    private fun scheduleInvite() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            toast("Allow the mic first")
            return
        }
        toast("Now open Minecraft")
        val app = applicationContext
        Handler(Looper.getMainLooper()).postDelayed({
            val manager = app.getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(
                NotificationChannel("invite", "Voice invites", NotificationManager.IMPORTANCE_HIGH)
            )
            // Tapping the notification starts MicService directly, so the game stays open
            val join = PendingIntent.getForegroundService(
                app, 0, Intent(app, MicService::class.java), PendingIntent.FLAG_IMMUTABLE
            )
            manager.notify(
                1,
                Notification.Builder(app, "invite")
                    .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                    .setContentTitle("Join voice")
                    .setContentText("Tap to turn the mic on")
                    .setContentIntent(join)
                    .setAutoCancel(true)
                    .build()
            )
        }, 10_000)
    }

    private fun toast(message: String) =
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()
}
