package com.rebu.app

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import java.io.File

/**
 * Live camera effects need real files: Agora reads sticker PNGs (watermarks)
 * and colour-filter LUTs (.cube) from a file path, not from the APK. This
 * copies assets/effects/ into the app's files folder once per app version and
 * hands back the folder's absolute path.
 */
class EffectsModule(context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context) {

  override fun getName() = "Effects"

  @ReactMethod
  fun prepare(promise: Promise) {
    Thread {
      try {
        val ctx = reactApplicationContext
        val dir = File(ctx.filesDir, "effects")
        val version = ctx.packageManager.getPackageInfo(ctx.packageName, 0).lastUpdateTime.toString()
        val stamp = File(dir, ".version")
        if (!stamp.exists() || stamp.readText() != version) {
          dir.mkdirs()
          for (name in ctx.assets.list("effects") ?: emptyArray()) {
            ctx.assets.open("effects/$name").use { input ->
              File(dir, name).outputStream().use { input.copyTo(it) }
            }
          }
          stamp.writeText(version)
        }
        promise.resolve(dir.absolutePath)
      } catch (e: Exception) {
        promise.reject("effects", e.message, e)
      }
    }.start()
  }
}

class EffectsPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
    listOf(EffectsModule(context))

  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
