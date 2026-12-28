package com.zerionx1.terminal

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.*
import android.graphics.drawable.*
import android.view.View
import androidx.core.graphics.PathParser

private fun tint(color: Int, a: Int) = (color and 0xffffff) or (a shl 24)

enum class Finish {
  PANEL,
  KEY,
  ACTIVE,
  INPUT,
  BAR,
  DESK,
}

private class Glass(context: Context, val finish: Finish) : Drawable() {
  private val d = context.resources.displayMetrics.density
  private val p = Paint(Paint.ANTI_ALIAS_FLAG)
  private val rect = RectF()
  private var fill: Shader? = null
  private val radius =
    d *
      when (finish) {
        Finish.PANEL -> 20
        Finish.BAR,
        Finish.DESK -> 0
        else -> 14
      }

  override fun onBoundsChange(b: Rect) {
    rect.set(b)
    val stops =
      when (finish) {
        Finish.DESK -> intArrayOf(ivory, rose, rose, ivory)
        Finish.PANEL -> intArrayOf(tint(ivory, 248), tint(ivory, 205), tint(ivory, 238))
        Finish.BAR -> intArrayOf(ivory, ivory)
        Finish.KEY -> intArrayOf(ivory, tint(rose, 201))
        Finish.ACTIVE -> intArrayOf(wine, ink)
        Finish.INPUT -> intArrayOf(tint(rose, 215), tint(ivory, 171))
      }
    fill =
      LinearGradient(
        0f,
        0f,
        b.width().toFloat(),
        b.height().coerceAtLeast(1).toFloat(),
        stops,
        null,
        Shader.TileMode.CLAMP,
      )
  }

  override fun draw(c: Canvas) {
    p.style = Paint.Style.FILL
    if (radius > 0 && finish != Finish.INPUT) {
      // Layered penumbra stays hardware accelerated on older Android releases.
      val depth = d * if (finish == Finish.PANEL) 6 else 2
      for (i in 1..6) {
        val shift = depth * i / 6
        c.save()
        c.translate(shift * .45f, shift)
        p.color = tint(wine, 4)
        c.drawRoundRect(rect, radius, radius, p)
        c.restore()
        c.save()
        c.translate(-shift * .36f, -shift * .55f)
        p.color = tint(ivory, 29)
        c.drawRoundRect(rect, radius, radius, p)
        c.restore()
      }
    }
    p.color = Color.WHITE
    p.shader = fill
    c.drawRoundRect(rect, radius, radius, p)
    p.shader = null
    if (radius > 0) {
      p.style = Paint.Style.STROKE
      p.strokeWidth = d
      p.color =
        when (finish) {
          Finish.INPUT,
          Finish.KEY -> tint(wine, 26)
          Finish.ACTIVE -> tint(ivory, 52)
          else -> ivory
        }
      c.drawRoundRect(rect, radius, radius, p)
    }
  }

  override fun setAlpha(a: Int) {}

  override fun setColorFilter(v: ColorFilter?) {}

  @Deprecated("Deprecated in Android") override fun getOpacity() = PixelFormat.TRANSLUCENT
}

fun View.finishAs(f: Finish) {
  val surface = Glass(context, f)
  background =
    if (f == Finish.ACTIVE || f == Finish.KEY)
      RippleDrawable(
        ColorStateList.valueOf(tint(if (f == Finish.ACTIVE) ivory else wine, 56)),
        surface,
        null,
      )
    else surface
}

private val shapes =
  mapOf(
    "Menu" to "M3 5H21 M3 12H17 M3 19H21",
    "Home" to "M3 10L12 3L21 10V21H15V14H9V21H3Z",
    "Chart" to
      "M5 3V7M5 16V21M3 7H7V16H3Z M12 2V5M10 5H14V12H10Z M12 12V18 M19 7V11M17 11H21V18H17Z M19 18V22",
    "Strategies" to "M2 7L12 2L22 7L12 12Z M2 12L12 17L22 12 M2 17L12 22L22 17",
    "P&L" to "M21 9V6H4Q2 6 3 4L17 2V6M3 5V19Q3 21 5 21H21V16M22 11H16Q13 14 16 16H22Z",
    "Alerts" to "M4 17Q6 14 6 10Q6 3 12 3Q18 3 18 10Q18 14 20 17Z M10 20Q12 23 14 20",
    "Account" to "M8 7A4 4 0 1 1 16 7A4 4 0 1 1 8 7 M4 21Q4 14 12 14Q20 14 20 21Z",
    "Risk" to "M12 2L21 6Q21 18 12 22Q3 18 3 6Z M8 12L11 15L16 9",
    "Ideas" to "M9 17Q2 10 7 5Q12 0 17 5Q22 10 15 17Z M10 21H14",
    "Zerion AI" to "M10 4Q11 13 19 13Q11 14 10 22Q9 14 2 13Q9 12 10 4Z M19 2V8M16 5H22",
    "Brokers" to "M8 3V8M16 3V8M5 8H19V11Q19 18 12 18Q5 18 5 11Z M12 18V22",
    "History" to "M3 10A9 9 0 1 1 4 17 M3 4V10H9 M12 7V12L16 15",
    "Options" to "M3 4H21V20H3Z M3 10H21M9 4V20M15 4V20",
    "Markets" to "M2 16L9 9L14 14L22 5 M16 5H22V11",
    "Watchlist" to "M5 3H19V21L12 16L5 21Z",
    "Journal" to "M5 3H20V21H5Z M3 8H7M3 16H7M11 8H16M11 12H16",
    "Backtests" to "M4 3V21H21 M8 16L12 10L16 13L21 5",
    "Back" to "M20 12H4M11 5L4 12L11 19",
    "Full" to "M4 10V4H10 M14 4H20V10 M4 14V20H10 M20 14V20H14",
    "Close" to "M5 5L19 19M19 5L5 19",
    "Show" to "M2 12Q12 -2 22 12Q12 26 2 12Z M9 12A3 3 0 1 1 15 12A3 3 0 1 1 9 12",
    "Hide" to "M2 12Q12 -2 22 12Q12 26 2 12Z M3 3L21 21",
    "Refresh" to "M21 10A9 9 0 1 0 20 17 M21 4V10H15",
  )

class Glyph(ctx: Context, name: String, color: Int, size: Int = 21) : Drawable() {
  private val path = PathParser.createPathFromPathData(shapes.getValue(name))!!
  private val p =
    Paint(Paint.ANTI_ALIAS_FLAG).apply {
      this.color = color
      style = Paint.Style.STROKE
      strokeWidth = 1.85f
      strokeCap = Paint.Cap.ROUND
      strokeJoin = Paint.Join.ROUND
    }

  init {
    setBounds(0, 0, size.dp(ctx), size.dp(ctx))
  }

  override fun draw(c: Canvas) {
    c.save()
    c.translate(bounds.left.toFloat(), bounds.top.toFloat())
    c.scale(bounds.width() / 24f, bounds.height() / 24f)
    c.drawPath(path, p)
    c.restore()
  }

  override fun setAlpha(a: Int) {
    p.alpha = a
  }

  override fun setColorFilter(v: ColorFilter?) {
    p.colorFilter = v
  }

  @Deprecated("Deprecated in Android") override fun getOpacity() = PixelFormat.TRANSLUCENT
}
