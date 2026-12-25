package com.rebu.app

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * Pushes from the server. Calls come as data only, so this runs (and rings) even
 * when REBU is closed. Android shows every other push by itself, except while REBU
 * is on screen: those arrive here too.
 */
class CallPushService : FirebaseMessagingService() {
  override fun onMessageReceived(message: RemoteMessage) {
    val d = message.data
    message.notification?.let {
      if (CallSession.read(this) != null) CallAlerts.showMessage(it.title.orEmpty(), it.body.orEmpty(), it.tag, d)
      return
    }
    val callId = d["callId"]?.takeIf { it.isNotEmpty() } ?: return
    when (d["kind"]) {
      "call" -> {
        // Signed out on this phone: nobody here to ring.
        if (CallSession.read(this) == null) return
        CallAlerts.show(callId, d["callerName"].orEmpty(), d["type"] == "video", d["ringMs"]?.toLongOrNull() ?: 30_000L)
      }
      "call_end" -> CallAlerts.finish(callId)
      else -> return
    }
    // On screen, the socket may have missed it: let the app check with the server.
    CallAlertsModule.emit("sync")
  }

  override fun onNewToken(token: String) = CallAlertsModule.emit("token")
}
