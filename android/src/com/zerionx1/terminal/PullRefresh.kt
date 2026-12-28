package com.zerionx1.terminal

import android.content.Context
import android.view.MotionEvent
import android.widget.ScrollView
import kotlin.math.abs

/** Only take over a downward drag that began at the top of a page. */
class PullRefresh(ctx: Context, private val action: () -> Unit) : ScrollView(ctx) {
  private var x = 0f
  private var y = 0f
  private var eligible = false
  private var pulling = false

  override fun dispatchTouchEvent(e: MotionEvent): Boolean {
    val content = getChildAt(0) ?: return super.dispatchTouchEvent(e)
    if (e.actionMasked == MotionEvent.ACTION_DOWN) {
      eligible = scrollY == 0
      x = e.x
      y = e.y
      pulling = false
    }
    val dy = e.y - y
    if (e.pointerCount > 1 || dy < -8.dp(context) || abs(e.x - x) > 20.dp(context) && !pulling)
      eligible = false
    if (eligible && e.actionMasked == MotionEvent.ACTION_MOVE && dy > 14.dp(context)) {
      if (!pulling) {
        val cancel = MotionEvent.obtain(e)
        cancel.action = MotionEvent.ACTION_CANCEL
        super.dispatchTouchEvent(cancel)
        cancel.recycle()
        pulling = true
      }
      content.translationY = minOf(60.dp(context).toFloat(), dy * .42f)
    }
    if (pulling) {
      if (e.actionMasked == MotionEvent.ACTION_UP || e.actionMasked == MotionEvent.ACTION_CANCEL) {
        pulling = false
        content.animate().translationY(0f).setDuration(160).start()
        if (eligible && dy >= 90.dp(context) && e.actionMasked == MotionEvent.ACTION_UP) action()
      }
      return true
    }
    return super.dispatchTouchEvent(e)
  }
}
