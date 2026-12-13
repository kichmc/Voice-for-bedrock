package com.kichuu.voicetest

import android.app.*
import android.content.Intent
import android.os.IBinder
import org.java_websocket.WebSocket
import org.java_websocket.handshake.ClientHandshake
import org.java_websocket.server.WebSocketServer
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.URL
import java.util.UUID

class HostService : Service() {

    companion object {
        @Volatile var running = false
    }

    private var server: WebSocketServer? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel("host", "Host running", NotificationManager.IMPORTANCE_LOW)
        )
        startForeground(3, status("Starting..."))
        running = true
        if (server == null) startServer()
        return START_NOT_STICKY
    }

    private fun startServer() {
        // 127.0.0.1 = only apps on this phone can connect
        server = object : WebSocketServer(InetSocketAddress("127.0.0.1", 8080)) {
            override fun onStart() = update("Waiting for Minecraft")

            override fun onOpen(conn: WebSocket, handshake: ClientHandshake) {
                // Ask Minecraft to tell us about chat messages
                conn.send(packet("subscribe", JSONObject().put("eventName", "PlayerMessage")))
                update("Minecraft connected")
            }

            override fun onMessage(conn: WebSocket, message: String) {
                val data = JSONObject(message)
                if (data.getJSONObject("header").optString("eventName") != "PlayerMessage") return
                val body = data.getJSONObject("body")
                if (body.optString("message") != "!join") return
                val player = body.optString("sender")
                // Network calls must not block the Minecraft connection
                Thread {
                    val result = sendInvite(player)
                    val command = JSONObject()
                        .put("version", 1)
                        .put("origin", JSONObject().put("type", "player"))
                        .put("commandLine", "say Voice invite $result: $player")
                    if (conn.isOpen) conn.send(packet("commandRequest", command))
                }.start()
            }

            override fun onClose(conn: WebSocket, code: Int, reason: String, remote: Boolean) =
                update("Minecraft disconnected")

            override fun onError(conn: WebSocket?, ex: Exception) = update("Error: ${ex.message}")
        }.apply {
            isReuseAddr = true
            start()
        }
    }

    private fun sendInvite(player: String): String = try {
        val key = getSharedPreferences("voice", MODE_PRIVATE).getString("key", "") ?: ""
        val http = URL("https://voice-test.ytnoob9656.workers.dev/join")
            .openConnection() as HttpURLConnection
        http.requestMethod = "POST"
        http.doOutput = true
        http.connectTimeout = 10000
        http.readTimeout = 10000
        http.setRequestProperty("x-host-key", key)
        http.outputStream.use { it.write(JSONObject().put("player", player).toString().toByteArray()) }
        val code = http.responseCode
        http.disconnect()
        if (code == 200) "sent" else "failed ($code)"
    } catch (e: Exception) {
        "failed (no internet?)"
    }

    private fun packet(purpose: String, body: JSONObject): String {
        val header = JSONObject()
            .put("version", 1)
            .put("requestId", UUID.randomUUID().toString())
            .put("messageType", "commandRequest")
            .put("messagePurpose", purpose)
        return JSONObject().put("header", header).put("body", body).toString()
    }

    private fun update(text: String) =
        getSystemService(NotificationManager::class.java).notify(3, status(text))

    private fun status(text: String): Notification =
        Notification.Builder(this, "host")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("Voice host")
            .setContentText(text)
            .setOnlyAlertOnce(true)
            .build()

    override fun onDestroy() {
        server?.stop(1000)
        server = null
        running = false
        super.onDestroy()
    }
}
