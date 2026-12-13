package com.kichuu.voicetest

import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.os.*
import android.view.Gravity
import android.widget.*
import com.google.firebase.messaging.FirebaseMessaging

class MainActivity : Activity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(48, 48, 48, 48)
            addView(button("Allow mic + notifications") { askPermissions() })
            addView(button("Start host") {
                startForegroundService(Intent(this@MainActivity, HostService::class.java))
            })
            addView(button("Stop host") {
                stopService(Intent(this@MainActivity, HostService::class.java))
            })
            addView(button("Copy push token") { copyToken() })
        })
    }

    private fun button(label: String, action: () -> Unit) = Button(this).apply {
        text = label
        setOnClickListener { action() }
    }

    private fun askPermissions() {
        val list = mutableListOf(Manifest.permission.RECORD_AUDIO)
        if (Build.VERSION.SDK_INT >= 33) list.add(Manifest.permission.POST_NOTIFICATIONS)
        requestPermissions(list.toTypedArray(), 1)
    }

    private fun copyToken() {
        FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
            if (task.isSuccessful) {
                getSystemService(ClipboardManager::class.java)
                    .setPrimaryClip(ClipData.newPlainText("token", task.result))
                Toast.makeText(this, "Token copied", Toast.LENGTH_SHORT).show()
            }
        }
    }
}
