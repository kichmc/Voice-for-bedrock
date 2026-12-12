package com.kichuu.voicetest

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

class PushService : FirebaseMessagingService() {
    // Runs when a data push arrives, even if the app was closed
    override fun onMessageReceived(message: RemoteMessage) {
        showInvite(this)
    }
}
