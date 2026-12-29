package com.zerionx1.terminal

import android.content.Context
import android.graphics.*
import android.view.View
import kotlin.math.*

/** Native, decorative brand illustration. The curves never represent financial data. */
class WelcomeArt(ctx: Context) : View(ctx) {
  private val p = Paint(Paint.ANTI_ALIAS_FLAG)
  private val mark = ctx.getDrawable(ctx.applicationInfo.icon)

  init {
    contentDescription = "Zerion X1. Welcome back."
  }

  override fun onDraw(c: Canvas) {
    val d = resources.displayMetrics.density
    c.scale(d, d)
    val w = width / d
    val h = height / d
    val frame = RectF(.6f, .6f, w - .6f, h - .6f)
    c.clipPath(Path().apply { addRoundRect(frame, 24f, 24f, Path.Direction.CW) })
    p.style = Paint.Style.FILL
    p.shader =
      LinearGradient(
        0f,
        h,
        w,
        -h * .13f,
        intArrayOf(ink, wine, rose),
        floatArrayOf(0f, .54f, 1f),
        Shader.TileMode.CLAMP,
      )
    c.drawPaint(p)
    val x = w * .81f
    val y = h * .44f
    val radius = min(w * .102f, h * .248f)
    p.shader =
      RadialGradient(
        x,
        y,
        radius * 2.25f,
        intArrayOf(ivory, 0x64D6B678, 0x00D6B678),
        null,
        Shader.TileMode.CLAMP,
      )
    c.drawCircle(x, y, radius * 2.25f, p)
    p.shader =
      LinearGradient(
        x,
        y - radius,
        x + radius * .5f,
        y + radius,
        ivory,
        gold,
        Shader.TileMode.CLAMP,
      )
    c.drawCircle(x, y, radius, p)
    p.shader = null
    p.style = Paint.Style.STROKE
    p.color = ivory
    p.alpha = 140
    p.strokeWidth = .6f
    c.drawCircle(x, y, radius + 5f, p)
    for (i in 0..3) {
      val v = i.toFloat()
      fun strand(n: Float): Path =
        Path().apply {
          moveTo(w * .33f, h + 12)
          cubicTo(
            w * .59f,
            h * (.1f + .19f * v) + n,
            w * .76f,
            h * (1.03f - .11f * v) + n,
            w + 6f,
            h * (.18f + .15f * v) + n,
          )
        }
      p.style = Paint.Style.FILL
      p.shader =
        LinearGradient(
          w * .44f,
          h,
          w,
          .48f * h,
          if (i % 2 == 0) wine else ink,
          if (i % 2 == 0) rose else wine,
          Shader.TileMode.CLAMP,
        )
      c.drawPath(
        strand(0f).apply {
          lineTo(w + 6, h + 16)
          close()
        },
        p,
      )
      p.shader = null
      p.style = Paint.Style.STROKE
      p.strokeWidth = .65f
      for (k in 0..7) {
        p.color = if (k == 0) gold else ivory
        p.alpha = if (k == 0) 210 else 44
        c.drawPath(strand(k * 3.2f), p)
      }
    }
    p.style = Paint.Style.FILL
    p.shader = LinearGradient(0f, h, w * .70f, h, ink, 0x00401B28, Shader.TileMode.CLAMP)
    c.drawRect(frame, p)
    p.shader = null
    p.color = ivory
    p.alpha = 55
    c.drawRoundRect(17f, 15f, 54f, 52f, 11f, 11f, p)
    mark?.setBounds(19, 17, 52, 50)
    mark?.draw(c)
    p.color = ivory
    p.typeface = Typeface.create("sans-serif-medium", 0)
    p.textSize = 14f
    p.letterSpacing = .05f
    c.drawText("Zerion X1", 63f, 39f, p)
    p.letterSpacing = 0f
    p.typeface = Typeface.create("serif", Typeface.BOLD)
    p.textSize = 27f
    p.textSize *= min(1f, w * .60f / p.measureText("Welcome back"))
    c.drawText("Welcome back", 18f, h - 37f, p)
    p.typeface = Typeface.create("sans-serif", 0)
    p.textSize = 12f
    p.color = ivory
    c.drawText("Markets   /   Strategies   /   Trades", 19f, h - 16f, p)
  }
}
