package com.kichuu.voicetest

import android.Manifest
import android.app.Activity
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
            val prefs = getSharedPreferences("voice", MODE_PRIVATE)
            val name = input("Your gamertag (exact)", prefs.getString("name", ""))
            val key = input("Host password (host only)", prefs.getString("key", ""))
            addView(name)
            addView(key)
            addView(button("Save") {
                save(name.text.toString().trim(), key.text.toString().trim())
            })
            addView(button("Start host") {
                startForegroundService(Intent(this@MainActivity, HostService::class.java))
            })
            addView(button("Stop host") {
                stopService(Intent(this@MainActivity, HostService::class.java))
            })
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

    private fun input(label: String, value: String?) = EditText(this).apply {
        hint = label
        setSingleLine()
        setText(value)
    }

    // A topic is like a channel: pushes for this gamertag come to this phone
    private fun save(name: String, key: String) {
        val prefs = getSharedPreferences("voice", MODE_PRIVATE)
        val old = prefs.getString("name", "") ?: ""
        val push = FirebaseMessaging.getInstance()
        if (old.isNotEmpty() && old != name) push.unsubscribeFromTopic(topicFor(old))
        prefs.edit().putString("name", name).putString("key", key).apply()
        if (name.isEmpty()) return
        push.subscribeToTopic(topicFor(name)).addOnCompleteListener {
            val text = if (it.isSuccessful) "Linked: $name" else "Failed, check internet"
            Toast.makeText(this, text, Toast.LENGTH_LONG).show()
        }
    }
}
