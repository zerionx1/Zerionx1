package com.zerionx1.terminal

import android.content.Context
import android.graphics.*
import android.view.View

/** A decorative engraving, never used as a market chart. */
class WelcomeArt(ctx: Context) : View(ctx) {
  private val p = Paint(Paint.ANTI_ALIAS_FLAG)
  private val mark = ctx.getDrawable(ctx.applicationInfo.icon)

  override fun onDraw(c: Canvas) {
    val d = resources.displayMetrics.density
    c.scale(d, d)
    val w = width / d
    val h = height / d
    c.clipPath(Path().apply { addRoundRect(RectF(0f, 0f, w, h), 23f, 23f, Path.Direction.CW) })
    p.shader = LinearGradient(0f, h, w, 0f, ink, wine, Shader.TileMode.CLAMP)
    c.drawPaint(p)
    p.shader = null
    p.style = Paint.Style.STROKE
    p.strokeWidth = .7f
    for (i in 0..27) {
      val n = i * 3.9f
      p.color = if (i % 5 == 0) gold else rose
      p.alpha = if (i % 5 == 0) 108 else 50
      c.drawPath(
        Path().apply {
          moveTo(w * .24f, h + 15 + n)
          cubicTo(w * .57f, h - 91 + n, w * .76f, h + 59 - n, w + 24, -42 + n * .55f)
        },
        p,
      )
    }
    p.style = Paint.Style.FILL
    p.color = gold
    c.drawCircle(w - 43f, 38f, 3.3f, p)
    p.alpha = 42
    c.drawCircle(w - 43f, 38f, 10f, p)
    p.color = ivory
    p.alpha = 32
    c.drawRoundRect(17f, 14f, 56f, 53f, 12f, 12f, p)
    mark?.setBounds(19, 16, 54, 51)
    mark?.draw(c)
    p.color = ivory
    p.typeface = Typeface.create("sans-serif-medium", 0)
    p.textSize = 15f
    c.drawText("Zerion X1", 65f, 39f, p)
    p.textSize = 26f
    p.typeface = Typeface.create("serif", Typeface.BOLD)
    c.drawText("Welcome back", 19f, h - 22f, p)
  }
}
