package com.rebu.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/** "Decline" on the call notification: tells the server without opening REBU. */
class CallDeclineReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val callId = intent.getStringExtra(CallAlerts.EXTRA_CALL) ?: return
    CallAlerts.finish(callId)
    val session = CallSession.read(context) ?: return
    val pending = goAsync()
    thread {
      try {
        val c = URL("${session.apiUrl}/api/calls/$callId/decline").openConnection() as HttpURLConnection
        c.requestMethod = "POST"
        c.connectTimeout = 4000
        c.readTimeout = 4000
        c.doOutput = true
        c.setRequestProperty("content-type", "application/json")
        c.setRequestProperty("authorization", "Bearer ${session.token}")
        c.outputStream.use { it.write("{}".toByteArray()) }
        val code = c.responseCode
        if (code >= 400) Log.w("RebuCalls", "decline answered $code")
        c.disconnect()
      } catch (e: Exception) {
        // No internet: the call rings out and counts as missed.
        Log.w("RebuCalls", "decline failed: ${e.message}")
      } finally {
        pending.finish()
      }
    }
  }
}

/** The signed-in session, for the decline button while JavaScript isn't running. */
class CallSession(val apiUrl: String, val token: String) {
  companion object {
    private fun prefs(c: Context) = c.getSharedPreferences("rebu.calls", Context.MODE_PRIVATE)

    fun read(c: Context): CallSession? {
      val url = prefs(c).getString("api", null) ?: return null
      val token = prefs(c).getString("token", null) ?: return null
      return CallSession(url, token)
    }

    fun save(c: Context, apiUrl: String, token: String) =
      prefs(c).edit().putString("api", apiUrl).putString("token", token).apply()

    fun clear(c: Context) = prefs(c).edit().clear().apply()
  }
}
