package com.rebu.app

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

class MainActivity : ReactActivity() {

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "Rebu"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)

  // ---- Opened from an incoming call (CallAlerts) ----

  private var answering = false

  override fun onCreate(savedInstanceState: Bundle?) {
    // Reopening from Recents repeats the old intent; that call is long over.
    val fromHistory = intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
    if (savedInstanceState == null && !fromHistory) {
      readCall(intent)
      readLink(intent)
    }
    super.onCreate(savedInstanceState)
  }

  override fun onNewIntent(intent: Intent) {
    readCall(intent)
    readLink(intent)
    super.onNewIntent(intent)
  }

  override fun onResume() {
    CallAlerts.appVisible = true
    CallAlerts.takeOver(answering)
    answering = false
    super.onResume()
  }

  override fun onPause() {
    CallAlerts.appVisible = false
    super.onPause()
  }

  private fun readCall(intent: Intent) {
    val callId = intent.getStringExtra(CallAlerts.EXTRA_CALL) ?: return
    val action = intent.getStringExtra(CallAlerts.EXTRA_ACTION) ?: CallAlerts.ACTION_OPEN
    CallAlertsModule.opened = callId to action
    answering = action == CallAlerts.ACTION_ANSWER
    showOverLockScreen(true)
    CallAlertsModule.emit("sync")
  }

  /** A tapped message or update: JavaScript opens the right screen (navigation/links.js). */
  private fun readLink(intent: Intent) {
    if (intent.hasExtra(CallAlerts.EXTRA_CALL) || !intent.hasExtra(CallAlerts.EXTRA_KIND)) return
    CallAlertsModule.openedLink = intent.getStringExtra(CallAlerts.EXTRA_LINK).orEmpty()
    CallAlertsModule.emit("link")
  }

  /** Only while a call is ringing or running; the rest of REBU stays locked. */
  fun showOverLockScreen(on: Boolean) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      setShowWhenLocked(on)
      setTurnScreenOn(on)
    } else {
      @Suppress("DEPRECATION")
      val flags = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
      if (on) window.addFlags(flags) else window.clearFlags(flags)
    }
  }
}
