package com.kichuu.voicetest

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.widget.*
import com.google.firebase.messaging.FirebaseMessaging

class MainActivity : Activity() {

    private lateinit var statusText: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val prefs = getSharedPreferences("voice", MODE_PRIVATE)

        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(40, 48, 40, 40)
        }

        layout.addView(TextView(this).apply {
            text = "Voice Chat"
            textSize = 28f
            gravity = Gravity.CENTER
        })

        layout.addView(TextView(this).apply {
            text = "One shared room for everyone"
            textSize = 16f
            gravity = Gravity.CENTER
            setPadding(0, 8, 0, 24)
        })

        layout.addView(TextView(this).apply {
            text = "MAIN VOICE ROOM"
            textSize = 20f
            gravity = Gravity.CENTER
            setPadding(0, 12, 0, 8)
        })

        layout.addView(TextView(this).apply {
            text = "Up to 6 players · Everyone can hear each other"
            textSize = 14f
            gravity = Gravity.CENTER
            setPadding(0, 0, 0, 20)
        })

        val joinButton = Button(this).apply {
            text = "Join Voice Chat"
            isEnabled = false
        }
        layout.addView(joinButton)

        layout.addView(TextView(this).apply {
            text = "Voice connection is not implemented yet. The next stage is WebRTC group audio."
            textSize = 13f
            gravity = Gravity.CENTER
            setPadding(0, 4, 0, 20)
        })

        layout.addView(button("Test microphone (local only)") {
            if (hasMicPermission()) {
                startForegroundService(Intent(this@MainActivity, MicService::class.java))
                statusText.text = "Local microphone test started. No audio is being sent to other players."
            } else {
                askPermissions()
            }
        })

        layout.addView(button("Stop microphone test") {
            stopService(Intent(this@MainActivity, MicService::class.java))
            statusText.text = "Microphone test stopped."
        })

        statusText = TextView(this).apply {
            text = "Ready"
            textSize = 14f
            gravity = Gravity.CENTER
            setPadding(0, 20, 0, 12)
        }
        layout.addView(statusText)

        layout.addView(TextView(this).apply {
            text = "DEVICE SETUP"
            textSize = 16f
            setPadding(0, 24, 0, 8)
        })

        val name = input("Your Minecraft gamertag (exact)", prefs.getString("name", ""))
        val key = input("Temporary host password", prefs.getString("key", ""))
        layout.addView(name)
        layout.addView(key)
        layout.addView(button("Save device setup") {
            save(name.text.toString().trim(), key.text.toString().trim())
        })
        layout.addView(button("Allow microphone + notifications") { askPermissions() })

        setContentView(ScrollView(this).apply { addView(layout) })
    }

    private fun button(label: String, action: () -> Unit) = Button(this).apply {
        text = label
        setOnClickListener { action() }
    }

    private fun input(label: String, value: String?) = EditText(this).apply {
        hint = label
        setSingleLine()
        setText(value)
    }

    private fun hasMicPermission(): Boolean =
        checkSelfPermission(Manifest.permission.RECORD_AUDIO) ==
            PackageManager.PERMISSION_GRANTED

    private fun askPermissions() {
        val list = mutableListOf(Manifest.permission.RECORD_AUDIO)
        if (Build.VERSION.SDK_INT >= 33) list.add(Manifest.permission.POST_NOTIFICATIONS)
        requestPermissions(list.toTypedArray(), 1)
    }

    // Each gamertag subscribes to its own Firebase notification topic.
    private fun save(name: String, key: String) {
        val prefs = getSharedPreferences("voice", MODE_PRIVATE)
        val old = prefs.getString("name", "") ?: ""
        val push = FirebaseMessaging.getInstance()
        if (old.isNotEmpty() && old != name) push.unsubscribeFromTopic(topicFor(old))
        prefs.edit().putString("name", name).putString("key", key).apply()
        if (name.isEmpty()) return
        push.subscribeToTopic(topicFor(name)).addOnCompleteListener {
            val message = if (it.isSuccessful) "Linked: $name" else "Failed, check internet"
            Toast.makeText(this, message, Toast.LENGTH_LONG).show()
        }
    }
}
