package com.zerionx1.terminal

import android.content.Context
import android.graphics.*
import android.view.*
import java.time.Instant
import java.util.Locale
import kotlin.math.*

val rose = Color.parseColor("#EFDEDF")
val ivory = Color.parseColor("#FFF9F9")
val ink = Color.parseColor("#401B28")
val wine = Color.parseColor("#702B41")
val gold = Color.parseColor("#D6B678")

fun fmt(n: Double) =
  if (!n.isFinite()) "—"
  else String.format(Locale.US, if (abs(n) < 1 && n != 0.0) "%,.6f" else "%,.2f", n)

fun Int.dp(c: Context) = (this * c.resources.displayMetrics.density).roundToInt()

class Candles(ctx: Context, val minutes: Int) : View(ctx) {
  data class Bar(val t: Long, val o: Double, var h: Double, var l: Double, var c: Double)

  private val bars = sortedMapOf<Long, Bar>()
  private val step = minutes * 60000L
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private var count = 34
  private var offset = 0
  private var down = 0f
  private val zoom =
    ScaleGestureDetector(
      ctx,
      object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
        override fun onScale(d: ScaleGestureDetector): Boolean {
          count = (count / d.scaleFactor).roundToInt().coerceIn(12, 120)
          invalidate()
          return true
        }
      },
    )

  override fun onTouchEvent(e: MotionEvent): Boolean {
    zoom.onTouchEvent(e)
    if (e.actionMasked == 0) down = e.x
    if (e.pointerCount > 1) parent.requestDisallowInterceptTouchEvent(true)
    if (e.actionMasked == 2 && !zoom.isInProgress) {
      val delta = ((e.x - down) * count / width.coerceAtLeast(1)).toInt()
      if (delta != 0) {
        offset = (offset + delta).coerceIn(0, max(0, bars.size - count))
        down = e.x
        invalidate()
      }
    }
    return true
  }

  fun history(rows: List<J>) {
    val latest = bars.values.toList()
    bars.clear()
    for (r in rows) runCatching {
      val t = Instant.parse(r.str("time")).toEpochMilli()
      val bar =
        Bar(t, r.getDouble("open"), r.getDouble("high"), r.getDouble("low"), r.getDouble("close"))
      bars[t]?.let {
        bar.h = max(it.h, bar.h)
        bar.l = min(it.l, bar.l)
        bar.c = it.c
      }
      bars[t] = bar
    }
    latest.forEach { b ->
      val t = b.t - Math.floorMod(b.t - (bars.lastEntryOrNull() ?: 0L), step)
      if (t >= (bars.lastEntryOrNull() ?: 0L)) {
        val dest = bars.getOrPut(t) { b.copy(t = t) }
        dest.h = max(dest.h, b.h)
        dest.l = min(dest.l, b.l)
        dest.c = b.c
      }
    }
    invalidate()
  }

  fun tick(q: Tick) {
    val anchor = bars.lastEntryOrNull() ?: 0L
    val t = q.time - Math.floorMod(q.time - anchor, step)
    if (t < anchor) return
    val v = q.price
    val b = bars.getOrPut(t) { Bar(t, v, v, v, v) }
    b.h = max(v, b.h)
    b.l = min(v, b.l)
    b.c = v
    if (bars.size > 1500) bars.remove(bars.firstKey())
    postInvalidateOnAnimation()
  }

  private fun java.util.SortedMap<Long, Bar>.lastEntryOrNull() = if (isEmpty()) null else lastKey()

  private val rising = Color.rgb(0, 126, 93)
  private val falling = Color.rgb(190, 32, 59)
  private val ist = java.time.ZoneId.of("Asia/Kolkata")
  private val clock =
    java.time.format.DateTimeFormatter.ofPattern(
        if (minutes >= 1440) "d MMM" else "HH:mm",
        Locale.US,
      )
      .withZone(ist)
  private var hint = "Fetching candles…"

  fun unavailable() {
    hint = "No price history available"
    invalidate()
  }

  override fun onDraw(c: Canvas) {
    val a = bars.values.toList().dropLast(offset).takeLast(count)
    val d = resources.displayMetrics.density
    c.clipRect(0, 0, width, height)
    paint.color = Color.WHITE
    c.drawRect(0f, 0f, width.toFloat(), height.toFloat(), paint)
    paint.textSize = 11 * d
    paint.color = ink
    if (a.isEmpty()) {
      c.drawText(hint, (width - paint.measureText(hint)) / 2, height / 2f, paint)
      return
    }
    val high = a.maxOf { it.h }
    val low = a.minOf { it.l }
    val range = max(max(.000001, abs(high) * .00001), high - low)
    val top = (high + low + range) / 2
    val last = a.last()
    val axis = (0..4).map { top - range * it / 4 }
    val w = width - (axis + last.c).maxOf { paint.measureText(fmt(it)) } - 14 * d
    if (w < 36 * d || height < 72 * d) return
    val dx = w / count
    fun y(v: Double) = ((top - v) / range * (height - 48 * d) + 15 * d).toFloat()
    fun x(i: Int) = (i + .5f + count - a.size) * dx
    for (n in axis) {
      paint.color = rose
      paint.strokeWidth = 1f
      c.drawLine(0f, y(n), w, y(n), paint)
      if (abs(y(n) - y(last.c)) > 17 * d) {
        paint.color = ink
        c.drawText(fmt(n), w + 7 * d, y(n) + 4 * d, paint)
      }
    }
    var right = -1f
    for (i in listOf(0, a.size / 2, a.lastIndex).distinct()) {
      val stamp = clock.format(Instant.ofEpochMilli(a[i].t))
      val size = paint.measureText(stamp)
      val start = (x(i) - size / 2).coerceIn(0f, max(0f, w - size))
      if (start < right) continue
      paint.color = rose
      c.drawLine(x(i), 10 * d, x(i), height - 25 * d, paint)
      paint.color = ink
      c.drawText(stamp, start, height - 6 * d, paint)
      right = start + size + 10 * d
    }
    a.forEachIndexed { i, b ->
      val pos = x(i)
      paint.color = if (b.c >= b.o) rising else falling
      paint.strokeWidth = max(1f, d * .8f)
      c.drawLine(pos, y(b.h), pos, y(b.l), paint)
      val first = y(max(b.o, b.c))
      c.drawRect(pos - dx * .36f, first, pos + dx * .36f, max(first + d, y(min(b.o, b.c))), paint)
    }
    val at = y(last.c)
    paint.pathEffect = DashPathEffect(floatArrayOf(4 * d, 3 * d), 0f)
    c.drawLine(0f, at, w, at, paint)
    paint.pathEffect = null
    c.drawRoundRect(w, at - 10 * d, width.toFloat(), at + 10 * d, 4 * d, 4 * d, paint)
    paint.color = Color.WHITE
    c.drawText(fmt(last.c), w + 7 * d, at + 4 * d, paint)
    paint.color = ink
    c.drawText(if (offset > 0) "Past" else "IST", w + 7 * d, height - 6 * d, paint)
  }
}
