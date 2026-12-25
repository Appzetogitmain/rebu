package com.rebu.app

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import com.google.firebase.messaging.FirebaseMessaging
import java.lang.ref.WeakReference

/** JavaScript side of [CallAlerts]; wrapped by src/utils/callAlerts.js. */
class CallAlertsModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "CallAlerts"

  override fun initialize() {
    super.initialize()
    current = WeakReference(reactApplicationContext)
  }

  @ReactMethod fun setSession(apiUrl: String, token: String) = CallSession.save(reactApplicationContext, apiUrl, token)

  @ReactMethod fun clearSession() = CallSession.clear(reactApplicationContext)

  @ReactMethod
  fun show(callId: String, name: String, video: Boolean, ringMs: Double) =
    CallAlerts.show(callId, name, video, ringMs.toLong())

  @ReactMethod
  fun handOver(callId: String, name: String, video: Boolean, ringMs: Double) =
    CallAlerts.handOver(callId, name, video, ringMs.toLong())

  @ReactMethod fun finish(callId: String) = CallAlerts.finish(callId)

  @ReactMethod fun startRinging(callId: String) = CallAlerts.startRinging(callId)

  @ReactMethod fun stopRinging(callId: String?) = CallAlerts.stopRinging(callId)

  /** Keeps a call going while she uses another app. since: connect time in ms, 0 while ringing. */
  @ReactMethod
  fun startOngoing(name: String, since: Double) =
    OngoingCallService.start(reactApplicationContext, name, since.toLong())

  @ReactMethod fun stopOngoing() = OngoingCallService.stop(reactApplicationContext)

  /** No call on screen any more: REBU goes back behind the lock screen. */
  @ReactMethod
  fun leaveLockScreen() {
    val activity = reactApplicationContext.currentActivity as? MainActivity ?: return
    activity.runOnUiThread { activity.showOverLockScreen(false) }
  }

  /** The call notification she tapped to open REBU → { callId, action } or null. Read once. */
  @ReactMethod
  fun takeOpened(promise: Promise) {
    val o = opened
    opened = null
    promise.resolve(
      o?.let {
        Arguments.createMap().apply {
          putString("callId", it.first)
          putString("action", it.second)
        }
      },
    )
  }

  /** The link of the message or update she tapped ("" = none given), or null. Read once. */
  @ReactMethod
  fun takeOpenedLink(promise: Promise) {
    val link = openedLink
    openedLink = null
    promise.resolve(link)
  }

  @ReactMethod
  fun setOpenChat(peerId: String?) {
    CallAlerts.openChat = peerId
  }

  @ReactMethod fun startRingback() = CallAlerts.startRingback()

  @ReactMethod fun stopRingback() = CallAlerts.stopRingback()

  /** This phone's push address, or null when Firebase isn't set up in this build. */
  @ReactMethod
  fun getPushToken(promise: Promise) {
    try {
      FirebaseMessaging.getInstance().token.addOnCompleteListener {
        promise.resolve(if (it.isSuccessful) it.result else null)
      }
    } catch (_: IllegalStateException) {
      promise.resolve(null)
    }
  }

  /** What would stop a call from ringing → { notifications, fullScreen, autostart }.
   * autostart: this brand closes apps for good unless the user allows them (no way to check). */
  @ReactMethod
  fun getAccess(promise: Promise) {
    val nm = NotificationManagerCompat.from(reactApplicationContext)
    promise.resolve(
      Arguments.createMap().apply {
        putBoolean("notifications", nm.areNotificationsEnabled())
        putBoolean("fullScreen", nm.canUseFullScreenIntent())
        putBoolean("autostart", Build.MANUFACTURER.lowercase() in AUTOSTART)
      },
    )
  }

  /** what: "notifications" | "fullScreen" | "autostart" */
  @ReactMethod
  fun openSettings(what: String) {
    val ctx = reactApplicationContext
    val app = Uri.parse("package:${ctx.packageName}")
    if (what == "autostart") {
      for ((pkg, cls) in AUTOSTART[Build.MANUFACTURER.lowercase()].orEmpty()) {
        try {
          ctx.startActivity(Intent().setClassName(pkg, cls).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
          return
        } catch (_: RuntimeException) {
          // Not on this version of the phone's software: try the next one.
        }
      }
      ctx.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      return
    }
    val intent =
      when {
        what == "fullScreen" && Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE ->
          Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, app)
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.O ->
          Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, ctx.packageName)
        else -> Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app)
      }
    try {
      ctx.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: android.content.ActivityNotFoundException) {
      ctx.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
  }

  companion object {
    private var current: WeakReference<ReactApplicationContext>? = null

    private val XIAOMI =
      listOf("com.miui.securitycenter" to "com.miui.permcenter.autostart.AutoStartManagementActivity")
    private val OPPO =
      listOf(
        "com.coloros.safecenter" to "com.coloros.safecenter.permission.startup.StartupAppListActivity",
        "com.coloros.safecenter" to "com.coloros.safecenter.startupapp.StartupAppListActivity",
        "com.oppo.safe" to "com.oppo.safe.permission.startup.StartupAppListActivity",
      )
    private val VIVO =
      listOf(
        "com.vivo.permissionmanager" to "com.vivo.permissionmanager.activity.BgStartUpManagerActivity",
        "com.iqoo.secure" to "com.iqoo.secure.ui.phoneoptimize.BgStartUpManager",
      )

    /** Brand → its "autostart" settings screens. */
    private val AUTOSTART =
      mapOf(
        "xiaomi" to XIAOMI, "redmi" to XIAOMI, "poco" to XIAOMI,
        "oppo" to OPPO, "realme" to OPPO,
        "vivo" to VIVO, "iqoo" to VIVO,
      )

    @Volatile var openedLink: String? = null

    /** callId to action, set by MainActivity. */
    @Volatile var opened: Pair<String, String>? = null

    /** type: "sync" (ask the server what is ringing) | "token" (new push address) |
     * "link" (she tapped a message or update) | "hangup" (hang up the running call) */
    fun emit(type: String) {
      val ctx = current?.get() ?: return
      if (ctx.hasActiveReactInstance()) ctx.emitDeviceEvent("rebuCall", type)
    }
  }
}

class CallAlertsPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
    listOf(CallAlertsModule(context))

  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
