package com.textboxhelper

import android.view.KeyEvent
import android.view.View
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.uimanager.UIManagerHelper

/**
 * Lets y and z change places on a connected keyboard, as on a German one, in the text fields JavaScript
 * names.
 *
 * React Native doesn't report hardware keys on Android, and a letter already in the text no longer
 * says which keyboard it came from. So the key itself is exchanged before the field handles it.
 */
class HardwareKeysModule(
  reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "HardwareKeys"

  @ReactMethod
  fun swapYAndZ(field: Int, on: Boolean, promise: Promise) {
    UiThreadUtil.runOnUiThread {
      try {
        val view = UIManagerHelper.getUIManagerForReactTag(reactApplicationContext, field)?.resolveView(field)
          ?: throw IllegalStateException("No text field $field")
        view.setOnKeyListener(if (on) swapListener else null)
        promise.resolve(null)
      } catch (error: Throwable) {
        promise.reject("E_HARDWARE_KEYS", error)
      }
    }
  }

  private val swapListener = View.OnKeyListener { view, keyCode, event ->
    val other = when (keyCode) {
      KeyEvent.KEYCODE_Y -> KeyEvent.KEYCODE_Z
      KeyEvent.KEYCODE_Z -> KeyEvent.KEYCODE_Y
      else -> return@OnKeyListener false
    }
    // The on-screen keyboard shows its letters itself; its keys come from a virtual device.
    if (event.device?.isVirtual != false) {
      return@OnKeyListener false
    }
    val swapped = KeyEvent(
      event.downTime, event.eventTime, event.action, other, event.repeatCount,
      event.metaState, event.deviceId, event.scanCode, event.flags, event.source
    )
    if (event.isCtrlPressed) {
      // Android looks for a shortcut (Ctrl+Z) only after the field left the key alone, and then by the
      // key as it came.
      if (event.action == KeyEvent.ACTION_DOWN) {
        view.onKeyShortcut(other, swapped)
      }
      true
    } else {
      // What the view does with a key no listener took.
      swapped.dispatch(view, view.keyDispatcherState, view)
    }
  }
}
