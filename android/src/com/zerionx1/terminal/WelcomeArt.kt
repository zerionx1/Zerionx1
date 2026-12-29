package com.zerionx1.terminal

import android.content.Context
import android.graphics.*
import android.view.View

/** Decorative, grain-lit plum panel. Render once at the actual display density. */
class WelcomeArt(ctx: Context, val signup: Boolean = false) : View(ctx) {
  private val p = Paint(Paint.ANTI_ALIAS_FLAG)
  private var plate: Bitmap? = null

  override fun onSizeChanged(w: Int, h: Int, oldW: Int, oldH: Int) {
    if (w <= 0 || h <= 0) return
    val d = resources.displayMetrics.density
    val random = java.util.Random(91)
    val bg = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    val c = Canvas(bg)
    c.clipPath(
      Path().apply {
        addRoundRect(RectF(0f, 0f, w.toFloat(), h.toFloat()), 17 * d, 17 * d, Path.Direction.CW)
      }
    )
    c.drawColor(ink)
    fun glow(x: Float, y: Float, r: Float, col: Int) {
      p.shader = RadialGradient(w * x, h * y, h * r, col, col and 0xffffff, Shader.TileMode.CLAMP)
      c.drawPaint(p)
    }
    glow(.23f, .32f, 1.05f, wine)
    glow(.99f, 1.22f, .92f, (gold and 0xffffff) or 0x70000000)
    p.shader = null
    p.color = ivory
    p.alpha = 15
    p.strokeWidth = d * .55f
    val dots =
      FloatArray(2 * (w * h / (d * d) * .22f).toInt()) {
        random.nextFloat() * (if (it % 2 == 0) w else h)
      }
    c.drawPoints(dots, p)
    p.alpha = 40
    p.style = Paint.Style.STROKE
    for (i in 0..19) c.drawOval(
      RectF(w * .68f + i * d * 1.65f, h * .31f + i * d * 3, w * 1.43f, h * 1.64f + i * d * 3),
      p,
    )
    p.style = Paint.Style.FILL
    p.color = gold
    c.drawCircle(w - 19 * d, 21 * d, 2.7f * d, p)
    plate = bg
  }

  override fun onDraw(c: Canvas) {
    plate?.let { c.drawBitmap(it, 0f, 0f, null) }
  }
}
