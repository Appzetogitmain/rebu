package com.rebu.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import androidx.core.content.ContextCompat

/**
 * Rings the host for an incoming call.
 *  - REBU not on screen: a ringing notification with Answer / Decline, full screen
 *    when the phone is locked. It works without JavaScript, so a push can ring a
 *    phone where REBU was closed.
 *  - REBU on screen: IncomingCallScreen shows the call; only ringtone and vibration
 *    are played here.
 */
object CallAlerts {
  // Android fixes a channel's sound when it is created: a new sound needs a new id
  // here, in the manifest and in the server's core/push.js.
  const val CHANNEL_CALLS = "calls_v2"
  const val CHANNEL_ACTIVITY = "activity_v1"
  const val CHANNEL_OFFERS = "offers_v1"
  const val CHANNEL_ONGOING = "ongoing"
  const val EXTRA_CALL = "rebu.callId"
  const val EXTRA_ACTION = "rebu.action"
  // The server's data keys: Firebase puts them on the intent of a tapped push.
  const val EXTRA_KIND = "kind"
  const val EXTRA_LINK = "deeplink"
  const val ACTION_OPEN = "open"
  const val ACTION_ANSWER = "answer"
  private const val MAX_RING_MS = 120_000L
  private const val TAG = "call"

  private val VIBRATION = longArrayOf(0, 1000, 1000)
  private val main = Handler(Looper.getMainLooper())

  /** MainActivity is on screen. */
  @Volatile var appVisible = false

  // Calls with a notification right now, and calls that must not ring (again):
  // pushes can arrive late, twice, or after the call has already ended.
  private val showing = LinkedHashMap<String, Long>()
  private val finished = LinkedHashSet<String>()

  private var ringingId: String? = null
  private var player: MediaPlayer? = null
  private val autoStop = Runnable { stopRinging(null) }

  private var ringback: MediaPlayer? = null

  /** The person whose chat is open: their messages need no banner. */
  @Volatile var openChat: String? = null

  private lateinit var app: Context

  /** A file in res/raw. By name, because ids change between builds. */
  private fun sound(name: String): Uri = Uri.parse("android.resource://${app.packageName}/raw/$name")
  private val ringtone get() = sound("call_ringtone")
  private val chime get() = sound("notify_chime")

  fun init(context: Context) {
    app = context.applicationContext
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val nm = app.getSystemService(NotificationManager::class.java)
    listOf("calls", "default").forEach(nm::deleteNotificationChannel) // from test builds
    nm.createNotificationChannel(
      NotificationChannel(CHANNEL_CALLS, "Incoming calls", NotificationManager.IMPORTANCE_HIGH).apply {
        description = "Rings when someone calls you"
        setSound(
          ringtone,
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build(),
        )
        enableVibration(true)
        vibrationPattern = VIBRATION
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      },
    )
    val chimeUse =
      AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_NOTIFICATION)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()
    nm.createNotificationChannel(
      NotificationChannel(CHANNEL_ACTIVITY, "Messages and activity", NotificationManager.IMPORTANCE_HIGH).apply {
        description = "Messages, gifts, missed calls and your account"
        setSound(chime, chimeUse)
        enableVibration(true)
      },
    )
    nm.createNotificationChannel(
      NotificationChannel(CHANNEL_OFFERS, "Offers and announcements", NotificationManager.IMPORTANCE_DEFAULT).apply {
        setSound(chime, chimeUse)
      },
    )
    nm.createNotificationChannel(
      NotificationChannel(CHANNEL_ONGOING, "Call in progress", NotificationManager.IMPORTANCE_LOW),
    )
  }

  // ---- notification ----

  @Synchronized
  fun show(callId: String, name: String, video: Boolean, ringMs: Long) {
    if (appVisible || callId in showing || callId in finished) return
    val nm = NotificationManagerCompat.from(app)
    if (!nm.areNotificationsEnabled()) return
    val open = activityIntent(callId, ACTION_OPEN)
    val caller = Person.Builder().setName(name.ifBlank { "Someone" }).setImportant(true).build()
    val ms = ringMs.coerceIn(1_000L, MAX_RING_MS)
    val n =
      NotificationCompat.Builder(app, CHANNEL_CALLS)
        .setSmallIcon(R.drawable.ic_stat_call)
        .setContentTitle(caller.name)
        .setContentText(if (video) "Incoming video call" else "Incoming voice call")
        .setCategory(NotificationCompat.CATEGORY_CALL)
        .setPriority(NotificationCompat.PRIORITY_MAX)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setOngoing(true)
        .setTimeoutAfter(ms)
        .setContentIntent(open)
        .setFullScreenIntent(open, true)
        .setStyle(
          NotificationCompat.CallStyle.forIncomingCall(
            caller,
            declineIntent(callId),
            activityIntent(callId, ACTION_ANSWER),
          ).setIsVideo(video),
        )
        // Android 7 has no channels; newer versions use the channel's.
        .setSound(ringtone, AudioManager.STREAM_RING)
        .setVibrate(VIBRATION)
        .build()
    // Keep ringing until she answers, declines or the call ends.
    n.flags = n.flags or Notification.FLAG_INSISTENT
    try {
      nm.notify(TAG, callId.hashCode(), n)
      showing[callId] = System.currentTimeMillis() + ms
    } catch (_: SecurityException) {
      // Notifications were switched off a moment ago.
    }
  }

  /** The call is over or answered: take it away and never ring for it again. */
  @Synchronized
  fun finish(callId: String) {
    finished.add(callId)
    if (finished.size > 50) finished.remove(finished.first())
    hide(callId)
    stopRinging(callId)
  }

  private fun hide(callId: String) {
    showing.remove(callId)
    NotificationManagerCompat.from(app).cancel(TAG, callId.hashCode())
  }

  /** REBU came to the front: its own screen rings from here on. */
  @Synchronized
  fun takeOver(answering: Boolean) {
    val now = System.currentTimeMillis()
    val live = showing.filterValues { it > now }.keys.firstOrNull()
    showing.keys.toList().forEach { hide(it) }
    if (live != null && !answering) startRinging(live)
  }

  /** She left REBU while it was ringing on screen. */
  fun handOver(callId: String, name: String, video: Boolean, ringMs: Long) {
    stopRinging(callId)
    // The power button silences a ringing phone; don't light it up again.
    if (app.getSystemService(PowerManager::class.java).isInteractive) show(callId, name, video, ringMs)
  }

  private fun activityIntent(callId: String, action: String): PendingIntent =
    PendingIntent.getActivity(
      app,
      "$action$callId".hashCode(),
      Intent(app, MainActivity::class.java)
        .setAction("rebu.call.$action")
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        .putExtra(EXTRA_CALL, callId)
        .putExtra(EXTRA_ACTION, action),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

  private fun declineIntent(callId: String): PendingIntent =
    PendingIntent.getBroadcast(
      app,
      callId.hashCode(),
      Intent(app, CallDeclineReceiver::class.java).putExtra(EXTRA_CALL, callId),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

  // ---- messages and updates while REBU is on screen ----

  /** Android shows pushes by itself only while REBU is not on screen. */
  fun showMessage(title: String, body: String, tag: String?, data: Map<String, String>) {
    // Not over a call, and not for the chat she is looking at.
    if (ringingId != null || ringback != null || OngoingCallService.running) return
    if (data["kind"] == "chat" && data["peerId"] == openChat) return
    val nm = NotificationManagerCompat.from(app)
    if (!nm.areNotificationsEnabled()) return
    val key = tag ?: "push-${System.nanoTime()}"
    val open =
      PendingIntent.getActivity(
        app,
        key.hashCode(),
        Intent(app, MainActivity::class.java)
          .setAction("rebu.open.$key")
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
          .putExtra(EXTRA_KIND, data["kind"].orEmpty())
          .putExtra(EXTRA_LINK, data["deeplink"].orEmpty()),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
    val promo = data["kind"] == "promo"
    val n =
      NotificationCompat.Builder(app, if (promo) CHANNEL_OFFERS else CHANNEL_ACTIVITY)
        .setSmallIcon(R.drawable.ic_stat_bell)
        .setContentTitle(title)
        .setContentText(body)
        .setStyle(NotificationCompat.BigTextStyle().bigText(body))
        .setPriority(if (promo) NotificationCompat.PRIORITY_DEFAULT else NotificationCompat.PRIORITY_HIGH)
        .setSound(chime, AudioManager.STREAM_NOTIFICATION)
        .setAutoCancel(true)
        .setContentIntent(open)
        .build()
    try {
      nm.notify(key, 0, n) // tag + id 0, as Firebase does: one line per tag
    } catch (_: SecurityException) {
      // Notifications were switched off a moment ago.
    }
  }

  // ---- what the caller hears until the host answers ----

  @Synchronized
  fun startRingback() {
    if (ringback != null) return
    val p = MediaPlayer()
    try {
      p.setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION_SIGNALLING)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build(),
      )
      p.setDataSource(app, sound("ringback"))
      p.isLooping = true
      p.prepare()
      p.start()
      ringback = p
    } catch (e: Exception) {
      Log.w("RebuCalls", "no ringback: ${e.message}")
      p.release()
    }
  }

  @Synchronized
  fun stopRingback() {
    ringback?.release()
    ringback = null
  }

  // ---- ringtone while REBU is on screen ----

  @Synchronized
  fun startRinging(callId: String) {
    if (ringingId == callId || callId in finished) return
    stopRinging(null)
    ringingId = callId
    main.postDelayed(autoStop, MAX_RING_MS)
    val audio = app.getSystemService(AudioManager::class.java)
    if (audio.ringerMode == AudioManager.RINGER_MODE_NORMAL) {
      val p = MediaPlayer()
      try {
        p.setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build(),
        )
        p.setDataSource(app, ringtone)
        p.isLooping = true
        p.prepare()
        p.start()
        player = p
      } catch (_: Exception) {
        p.release() // vibration only
      }
    }
    if (audio.ringerMode != AudioManager.RINGER_MODE_SILENT) {
      val v = vibrator() ?: return
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        v.vibrate(VibrationEffect.createWaveform(VIBRATION, 0))
      } else {
        @Suppress("DEPRECATION") v.vibrate(VIBRATION, 0)
      }
    }
  }

  /** callId null: whatever is ringing. */
  @Synchronized
  fun stopRinging(callId: String?) {
    if (ringingId == null || (callId != null && callId != ringingId)) return
    ringingId = null
    main.removeCallbacks(autoStop)
    player?.run {
      try { stop() } catch (_: IllegalStateException) {}
      release()
    }
    player = null
    vibrator()?.cancel()
  }

  private fun vibrator(): Vibrator? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      ContextCompat.getSystemService(app, VibratorManager::class.java)?.defaultVibrator
    } else {
      ContextCompat.getSystemService(app, Vibrator::class.java)
    }
}
