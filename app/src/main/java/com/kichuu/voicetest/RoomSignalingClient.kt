package com.kichuu.voicetest

import org.java_websocket.client.WebSocketClient
import org.java_websocket.handshake.ServerHandshake
import org.java_websocket.enums.ReadyState
import org.json.JSONObject
import java.net.URI

/**
 * Signaling-only WebSocket client for the single Main Voice Room.
 * It exchanges WebRTC offers/answers/ICE data; it does not carry audio.
 */
class RoomSignalingClient(
    private val endpoint: String,
    private val playerName: String,
    private val roomToken: String,
    private val listener: Listener
) {
    interface Listener {
        fun onConnected()
        fun onMessage(message: JSONObject)
        fun onDisconnected(reason: String)
        fun onError(reason: String)
    }

    private var socket: WebSocketClient? = null

    fun connect() {
        val currentSocket = socket
        if (currentSocket != null && currentSocket.readyState != ReadyState.CLOSED) return
        val uri = try {
            val base = URI(endpoint)
            val separator = if (base.rawQuery.isNullOrEmpty()) "?" else "&"
            URI(base.toString() + separator + "name=" +
                java.net.URLEncoder.encode(playerName, "UTF-8"))
        } catch (e: Exception) {
            listener.onError("Invalid signaling URL: ${e.message}")
            return
        }

        if (roomToken.isBlank()) {
            listener.onError("Missing private room token")
            return
        }

        socket = object : WebSocketClient(uri, mapOf("Authorization" to "Bearer $roomToken")) {
            override fun onOpen(handshakedata: ServerHandshake?) {
                listener.onConnected()
            }

            override fun onMessage(message: String?) {
                if (message.isNullOrBlank()) return
                try {
                    listener.onMessage(JSONObject(message))
                } catch (e: Exception) {
                    listener.onError("Invalid server message")
                }
            }

            override fun onClose(code: Int, reason: String?, remote: Boolean) {
                listener.onDisconnected(reason ?: "Connection closed")
            }

            override fun onError(ex: Exception?) {
                listener.onError(ex?.message ?: "WebSocket error")
            }
        }.also { it.connect() }
    }

    fun sendSignal(type: String, targetClientId: String, payload: JSONObject) {
        if (type !in setOf("offer", "answer", "ice")) return
        val message = JSONObject()
            .put("type", type)
            .put("to", targetClientId)
            .put("payload", payload)
        val active = socket
        if (active?.isOpen == true) active.send(message.toString())
        else listener.onError("Not connected to Main Voice Room")
    }

    fun leave() {
        val active = socket
        if (active?.isOpen == true) {
            active.send(JSONObject().put("type", "leave").toString())
            active.close()
        } else {
            active?.close()
        }
        socket = null
    }
}
