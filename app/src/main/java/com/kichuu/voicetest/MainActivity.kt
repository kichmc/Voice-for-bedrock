package com.kichuu.voicetest

import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.pm.PackageManager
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
            addView(button("1. Allow mic + notifications") { askPermissions() })
            addView(button("2. Send invite in 10 seconds") { scheduleInvite() })
            addView(button("3. Copy push token") { copyToken() })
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

    private fun scheduleInvite() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            toast("Allow the mic first")
            return
        }
        toast("Now open Minecraft")
        val app = applicationContext
        Handler(Looper.getMainLooper()).postDelayed({ showInvite(app) }, 10_000)
    }

    // The token is this phone's push address
    private fun copyToken() {
        FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
            if (!task.isSuccessful) {
                toast("Token failed: ${task.exception?.message}")
                return@addOnCompleteListener
            }
            getSystemService(ClipboardManager::class.java)
                .setPrimaryClip(ClipData.newPlainText("token", task.result))
            toast("Token copied")
        }
    }

    private fun toast(message: String) =
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()
}
