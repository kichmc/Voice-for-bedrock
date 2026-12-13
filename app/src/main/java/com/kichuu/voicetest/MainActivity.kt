package com.kichuu.voicetest

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.widget.*
import com.google.firebase.messaging.FirebaseMessaging

class MainActivity : Activity() {
    private val prefs by lazy { getSharedPreferences("voice", MODE_PRIVATE) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        showCurrentScreen()
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        setIntent(intent)
        showCurrentScreen()
    }

    private fun showCurrentScreen() {
        val savedName = prefs.getString("name", "").orEmpty()
        if (savedName.isBlank()) showSetupScreen() else showRoomScreen(savedName)
    }

    private fun baseLayout(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER_HORIZONTAL
        setPadding(48, 48, 48, 48)
        setBackgroundColor(0xFF101820.toInt())
    }

    private fun title(text: String, size: Float = 26f) = TextView(this).apply {
        this.text = text
        textSize = size
        setTextColor(0xFFFFFFFF.toInt())
        typeface = Typeface.DEFAULT_BOLD
        gravity = Gravity.CENTER
    }

    private fun subtitle(text: String) = TextView(this).apply {
        this.text = text
        textSize = 15f
        setTextColor(0xFFB9C6D2.toInt())
        gravity = Gravity.CENTER
    }

    private fun actionButton(text: String, action: () -> Unit) = Button(this).apply {
        this.text = text
        isAllCaps = false
        setOnClickListener { action() }
    }

    private fun showSetupScreen() {
        val root = baseLayout()
        root.addView(title("Device Setup"))
        root.addView(subtitle("Link this phone to your Minecraft gamertag"), margin(8, 8, 8, 24))

        val name = EditText(this).apply {
            hint = "Minecraft gamertag (exact)"
            setSingleLine()
            setTextColor(0xFFFFFFFF.toInt())
            setHintTextColor(0xFFB9C6D2.toInt())
        }
        root.addView(name, matchWidth())
        root.addView(actionButton("Allow permissions") { askPermissions() }, margin(0, 16, 0, 4))
        root.addView(actionButton("Save device") {
            val gamertag = name.text.toString().trim()
            if (gamertag.isBlank()) {
                Toast.makeText(this, "Enter your exact Minecraft gamertag", Toast.LENGTH_LONG).show()
            } else {
                saveGamertag(gamertag)
            }
        }, margin(0, 8, 0, 0))
        setContentView(root)
    }

    private fun showRoomScreen(gamertag: String) {
        val root = baseLayout()
        root.addView(title("Voice Chat"))
        root.addView(subtitle("Device linked: $gamertag"), margin(8, 8, 8, 28))

        val room = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(32, 36, 32, 36)
            setBackgroundColor(0xFF243342.toInt())
        }
        room.addView(title("Main Voice Room", 22f))
        room.addView(subtitle("One shared room · Up to 6 players"), margin(0, 10, 0, 0))
        root.addView(room, margin(0, 8, 0, 20))

        root.addView(actionButton("Voice connection — coming next") {
            Toast.makeText(this, "WebRTC voice connection is the next development step", Toast.LENGTH_LONG).show()
        }, matchWidth())
        root.addView(subtitle("Your phone is ready to receive Minecraft join notifications."), margin(8, 18, 8, 0))
        root.addView(actionButton("Change device setup") { showSetupScreen() }, margin(0, 28, 0, 0))
        setContentView(root)
    }

    private fun saveGamertag(name: String) {
        val old = prefs.getString("name", "").orEmpty()
        val messaging = FirebaseMessaging.getInstance()
        if (old.isNotEmpty() && old != name) messaging.unsubscribeFromTopic(topicFor(old))
        prefs.edit().putString("name", name).remove("key").apply()
        messaging.subscribeToTopic(topicFor(name)).addOnCompleteListener { task ->
            if (task.isSuccessful) {
                Toast.makeText(this, "Device linked: $name", Toast.LENGTH_LONG).show()
                showRoomScreen(name)
            } else {
                Toast.makeText(this, "Saved, but notification linking failed. Check internet and try again.", Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun askPermissions() {
        val needed = mutableListOf(Manifest.permission.RECORD_AUDIO)
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        if (Build.VERSION.SDK_INT < 23 || needed.all { checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }) {
            Toast.makeText(this, "Required permissions are already allowed", Toast.LENGTH_SHORT).show()
        } else {
            requestPermissions(needed.toTypedArray(), 1)
        }
    }

    private fun matchWidth() = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
    private fun margin(left: Int, top: Int, right: Int, bottom: Int) = LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
    ).apply { setMargins(left, top, right, bottom) }
}
