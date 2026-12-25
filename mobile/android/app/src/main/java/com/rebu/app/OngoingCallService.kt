package com.rebu.app

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import androidx.core.app.ServiceCompat
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * Runs during a call so it carries on while she uses another app or the screen is
 * off. Without it Android silences the microphone and may close REBU.
 *
 * It is a headless JS task because React Native stops all timers in the background;
 * then a short network drop could never reconnect and the server would end the call.
 *
 * Microphone only: the camera is paused while REBU is not on screen (CallScreen.js).
 */
class OngoingCallService : HeadlessJsTaskService() {
  private var taskStarted = false

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_HANG_UP) {
      CallAlertsModule.emit("hangup")
      return START_NOT_STICKY
    }
    try {
      ServiceCompat.startForeground(
        this,
        NOTIFICATION_ID,
        notification(intent),
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0,
      )
    } catch (e: RuntimeException) {
      // REBU left the screen a moment ago, or has no microphone permission.
      // CallScreen tries again when it is back on screen.
      Log.w("RebuCalls", "call can't run in the background: ${e.message}")
      if (!taskStarted) stopSelf()
      return START_NOT_STICKY
    }
    running = true
    if (!taskStarted) {
      taskStarted = true
      startTask(HeadlessJsTaskConfig(TASK, Arguments.createMap(), 0, true))
    }
    // A killed process has no call left to continue.
    return START_NOT_STICKY
  }

  /** She swiped REBU away: that ends the call. */
  override fun onTaskRemoved(rootIntent: Intent?) {
    CallAlertsModule.emit("hangup")
    super.onTaskRemoved(rootIntent)
  }

  override fun onDestroy() {
    running = false
    super.onDestroy()
  }

  private fun notification(intent: Intent?) =
    NotificationCompat.Builder(this, CallAlerts.CHANNEL_ONGOING).run {
      val name = intent?.getStringExtra(EXTRA_NAME).orEmpty().ifBlank { "REBU" }
      val since = intent?.getLongExtra(EXTRA_SINCE, 0L) ?: 0L
      setSmallIcon(R.drawable.ic_stat_call)
      setContentTitle(name)
      setContentText(if (since > 0) "Call in progress" else "Calling…")
      setCategory(NotificationCompat.CATEGORY_CALL)
      setOngoing(true)
      setSilent(true)
      if (since > 0) setWhen(since).setShowWhen(true).setUsesChronometer(true)
      setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      setContentIntent(
        PendingIntent.getActivity(
          this@OngoingCallService,
          0,
          Intent(this@OngoingCallService, MainActivity::class.java)
            .setAction("rebu.call.return")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        ),
      )
      setStyle(
        NotificationCompat.CallStyle.forOngoingCall(
          Person.Builder().setName(name).setImportant(true).build(),
          PendingIntent.getService(
            this@OngoingCallService,
            0,
            Intent(this@OngoingCallService, OngoingCallService::class.java).setAction(ACTION_HANG_UP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
          ),
        ),
      )
      build()
    }

  companion object {
    @Volatile var running = false
      private set

    private const val TASK = "RebuOngoingCall" // registered in index.js
    private const val NOTIFICATION_ID = 7001
    private const val ACTION_HANG_UP = "rebu.call.hangup"
    private const val EXTRA_NAME = "name"
    private const val EXTRA_SINCE = "since"

    /** Starts it, or updates its notification. since: when the call connected (0 = still ringing). */
    fun start(context: Context, name: String, since: Long) {
      try {
        // Not startForegroundService: that crashes REBU if Android then refuses the microphone.
        context.startService(
          Intent(context, OngoingCallService::class.java).putExtra(EXTRA_NAME, name).putExtra(EXTRA_SINCE, since),
        )
      } catch (e: IllegalStateException) {
        Log.w("RebuCalls", "call service not started: ${e.message}")
      }
    }

    fun stop(context: Context) {
      context.stopService(Intent(context, OngoingCallService::class.java))
    }
  }
}
