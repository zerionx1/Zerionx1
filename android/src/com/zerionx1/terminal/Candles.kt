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

class Candles(ctx: Context, val minutes: Int, val state: State = State()) : View(ctx) {
  var fxPrecision: Int? = null

  private fun formatPrice(v: Double) =
    fxPrecision?.let { String.format(Locale.US, "%." + it + "f", v) } ?: fmt(v)

  data class Bar(val t: Long, val o: Double, var h: Double, var l: Double, var c: Double)

  private val bars = java.util.TreeMap<Long, Bar>()
  private val step = minutes * 60000L
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)

  data class Point(val time: Long, val price: Double)

  data class Drawing(val kind: String, val a: Point, val b: Point)

  class State {
    var count = 34
    var offset = 0
    val drawings = mutableListOf<Drawing>()
    var tool = ""
    var start: Point? = null
  }

  private var pick: ((Float, Float) -> Point)? = null
  private val marks = mutableMapOf<Long, MutableList<Boolean>>()
  private val overlays = mutableListOf<Map<Long, Double>>()

  private data class Position(val entry: Double, val caption: () -> String, val close: () -> Unit)

  private val positions = mutableListOf<Position>()
  private val hits = mutableListOf<Pair<RectF, Position>>()
  private var pressed: Pair<RectF, Position>? = null

  fun position(entry: Double, caption: () -> String, close: () -> Unit) {
    if (entry.isFinite() && entry > 0) {
      positions.add(Position(entry, caption, close))
      invalidate()
    }
  }

  private var lowX = 0f
  private var lowY = 0f
  private var multi = false
  private var dragging = false
  private var count: Int
    get() = state.count
    set(v) {
      state.count = v
    }

  private var offset: Int
    get() = state.offset
    set(v) {
      state.offset = v
    }

  fun action(tool: String) {
    when (tool) {
      "Zoom +" -> rescale(1.35f)
      "Zoom −" -> rescale(.75f)
      "Earlier" -> offset = min(offset + count / 2, max(0, bars.size - count))
      "Later" -> offset = max(0, offset - count / 2)
      "Latest" -> offset = 0
      "Undo" -> {
        if (state.drawings.isNotEmpty()) state.drawings.removeAt(state.drawings.lastIndex)
      }
      "Clear" -> state.drawings.clear()
    }
    state.start = null
    state.tool = if (tool in listOf("Trend line", "Fibonacci", "Price line")) tool else ""
    if (state.tool.isNotEmpty())
      android.widget.Toast.makeText(
          context,
          if (tool == "Price line") "Tap a price" else "Tap two points",
          android.widget.Toast.LENGTH_SHORT,
        )
        .show()
    invalidate()
  }

  private fun rescale(f: Float) {
    if (!f.isFinite() || f <= 0) return
    count = (count / f).roundToInt().coerceIn(8, 180)
    offset = offset.coerceIn(0, max(0, bars.size - count))
    invalidate()
  }

  fun studies(data: J) {
    marks.clear()
    overlays.clear()
    val times = data.optJSONArray("times") ?: return
    for (study in data.opt("plots").rows()) {
      for (m in study.opt("points").rows()) {
        val t = times.optLong(m.optInt("index", -1), 0)
        if (t > 0) marks.getOrPut(t) { mutableListOf() }.add(m.str("side") == "up")
      }
      if (study.optBoolean("oscillator")) continue
      val lines = study.optJSONArray("lines") ?: continue
      for (i in 0 until lines.length()) {
        val values = lines.optJSONArray(i) ?: continue
        val map = mutableMapOf<Long, Double>()
        for (j in 0 until times.length()) values
          .optDouble(j)
          .takeIf { it.isFinite() }
          ?.let { map[times.optLong(j)] = it }
        overlays.add(map)
      }
    }
    invalidate()
  }

  private var down = 0f
  private val zoom =
    ScaleGestureDetector(
      ctx,
      object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
        override fun onScale(d: ScaleGestureDetector): Boolean {
          rescale(d.scaleFactor)
          invalidate()
          return true
        }
      },
    )

  override fun onTouchEvent(e: MotionEvent): Boolean {
    if (e.actionMasked == MotionEvent.ACTION_DOWN)
      pressed = hits.firstOrNull { it.first.contains(e.x, e.y) }
    pressed?.let { target ->
      parent.requestDisallowInterceptTouchEvent(true)
      if (
        e.pointerCount > 1 ||
          !target.first.contains(e.x, e.y) ||
          e.actionMasked == MotionEvent.ACTION_CANCEL
      )
        pressed = null
      if (e.actionMasked == MotionEvent.ACTION_UP && pressed == target) {
        pressed = null
        target.second.close()
      }
      return true
    }
    if (e.actionMasked == MotionEvent.ACTION_DOWN) {
      lowX = e.x
      lowY = e.y
      down = e.x
      multi = false
      dragging = false
      parent.requestDisallowInterceptTouchEvent(true)
    }
    if (e.pointerCount > 1) multi = true
    zoom.onTouchEvent(e)
    if (e.actionMasked == MotionEvent.ACTION_MOVE && !multi) {
      val dx = abs(e.x - lowX)
      val dy = abs(e.y - lowY)
      if (!dragging && dy > dx && dy > 10.dp(context)) {
        parent.requestDisallowInterceptTouchEvent(false)
        return true
      }
      if (dx > 6.dp(context)) dragging = true
      val delta = ((e.x - down) * count / (width - 70.dp(context)).coerceAtLeast(1)).toInt()
      if (dragging && delta != 0) {
        offset = (offset + delta).coerceIn(0, max(0, bars.size - count))
        down = e.x
        invalidate()
      }
    }
    if (e.actionMasked == MotionEvent.ACTION_UP) {
      if (!multi && !dragging && state.tool.isNotEmpty())
        pick?.invoke(e.x, e.y)?.let { point ->
          val first = state.start
          if (first == null && state.tool != "Price line") state.start = point
          else {
            state.drawings.add(Drawing(state.tool, first ?: point, point))
            state.start = null
            state.tool = ""
          }
          invalidate()
        }
      parent.requestDisallowInterceptTouchEvent(false)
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
    if (t > anchor && offset > 0) offset++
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
    hits.clear()
    if (bars.size > 1) offset = offset.coerceIn(0, max(0, bars.size - count))
    val a = bars.descendingMap().values.asSequence().drop(offset).take(count).toList().asReversed()
    val d = resources.displayMetrics.density
    c.clipRect(0, 0, width, height)
    paint.color = Color.WHITE
    c.drawRect(0f, 0f, width.toFloat(), height.toFloat(), paint)
    paint.textSize = 11 * d
    paint.color = ink
    if (a.isEmpty()) {
      c.drawText(hint, (width - paint.measureText(hint)) / 2, height / 2f, paint)
      positionLabels(c, width.toFloat(), d) { 30 * d }
      return
    }
    val high = a.maxOf { it.h }
    val low = a.minOf { it.l }
    val range = max(max(.000001, abs(high) * .00001), high - low)
    val top = (high + low + range) / 2
    val last = a.last()
    val axis = (0..4).map { top - range * it / 4 }
    val w = width - (axis + last.c).maxOf { paint.measureText(formatPrice(it)) } - 14 * d
    if (w < 36 * d || height < 72 * d) return
    val dx = w / count
    fun y(v: Double) = ((top - v) / range * (height - 48 * d) + 15 * d).toFloat()
    fun x(i: Int) = (i + .5f + count - a.size) * dx
    for (n in axis) {
      paint.color = rose
      paint.strokeWidth = 1f
      c.drawLine(0f, y(n), w, y(n), paint)
      if (offset > 0 || abs(y(n) - y(last.c)) > 17 * d) {
        paint.color = ink
        c.drawText(formatPrice(n), w + 7 * d, y(n) + 4 * d, paint)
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
    pick = { px, py ->
      val n = ((px - x(0)) / dx).roundToInt().coerceIn(0, a.lastIndex)
      Point(a[n].t, top - (py - 15 * d).coerceIn(0f, height - 48 * d) / (height - 48 * d) * range)
    }
    c.save()
    c.clipRect(0f, 0f, w, height - 20 * d)
    paint.strokeWidth = 1.3f * d
    overlays.forEachIndexed { idx, values ->
      paint.color = if (idx % 2 == 0) wine else gold
      for (i in 1..a.lastIndex) {
        val p = values[a[i - 1].t] ?: continue
        val q = values[a[i].t] ?: continue
        c.drawLine(x(i - 1), y(p), x(i), y(q), paint)
      }
    }
    a.forEachIndexed { i, b ->
      marks[b.t]?.distinct()?.forEach { up ->
        val pos = x(i)
        val base = if (up) y(b.l) + 2 * d else y(b.h) - 2 * d
        val end = base + (if (up) 7 else -7) * d
        paint.color = if (up) rising else falling
        c.drawPath(
          Path().apply {
            moveTo(pos, base)
            lineTo(pos - 4 * d, end)
            lineTo(pos + 4 * d, end)
            close()
          },
          paint,
        )
      }
    }
    fun sx(p: Point): Float {
      val ix = a.indexOfFirst { it.t >= p.time }
      return when {
        ix < 0 -> w + dx
        p.time < a.first().t -> -dx
        else -> x(ix)
      }
    }
    fun level(v: Double, label: String) {
      paint.color = wine
      c.drawLine(0f, y(v), w, y(v), paint)
      c.drawText(label + " " + formatPrice(v), 3 * d, y(v) - 3 * d, paint)
    }
    positions.forEach { pos ->
      paint.color = wine
      c.drawLine(0f, y(pos.entry), w, y(pos.entry), paint)
    }
    state.start?.let {
      paint.color = wine
      c.drawCircle(sx(it), y(it.price), 4 * d, paint)
    }
    for (line in state.drawings) {
      val u = line.a
      val v = line.b
      paint.color = wine
      when (line.kind) {
        "Price line" -> level(u.price, "")
        "Trend line" ->
          if (max(u.time, v.time) >= a.first().t && min(u.time, v.time) <= a.last().t)
            c.drawLine(sx(u), y(u.price), sx(v), y(v.price), paint)
        "Fibonacci" ->
          for (f in listOf(0.0, .236, .382, .5, .618, .786, 1.0)) level(
            v.price + f * (u.price - v.price),
            "${(f*1000).roundToInt()/10.0}%",
          )
      }
    }
    c.restore()
    if (offset == 0) {
      val at = y(last.c)
      paint.pathEffect = DashPathEffect(floatArrayOf(4 * d, 3 * d), 0f)
      c.drawLine(0f, at, w, at, paint)
      paint.pathEffect = null
      c.drawRoundRect(w, at - 10 * d, width.toFloat(), at + 10 * d, 4 * d, 4 * d, paint)
      paint.color = Color.WHITE
      c.drawText(formatPrice(last.c), w + 7 * d, at + 4 * d, paint)
    }
    paint.color = ink
    c.drawText(if (offset > 0) "Past" else "IST", w + 7 * d, height - 6 * d, paint)
    positionLabels(c, w, d, ::y)
  }

  private fun positionLabels(c: Canvas, w: Float, d: Float, y: (Double) -> Float) {
    paint.textAlign = Paint.Align.LEFT
    paint.style = Paint.Style.FILL
    paint.typeface = Typeface.DEFAULT
    // Price and P&L use the same mark as Positions. Pin remote entries at an edge.
    val taken = mutableListOf<Float>()
    for (pos in positions.sortedBy { it.entry }) {
      val center = y(pos.entry)
      val limit = height - 41 * d
      if (limit < 22 * d) continue
      val cy =
        (listOf(center.coerceIn(22 * d, limit)) +
            (0..(limit / (44 * d)).toInt()).map { 22 * d + it * 44 * d })
          .filter { v -> v <= limit && taken.none { abs(it - v) < 43 * d } }
          .minByOrNull { abs(it - center) } ?: continue
      taken.add(cy)
      val right = minOf(maxOf(w, minOf(width.toFloat(), 170 * d)) - 2 * d, 204 * d)
      if (right < 95 * d) continue
      val arrow =
        when {
          center < 0 -> "↑ "
          center > height - 30 * d -> "↓ "
          else -> ""
        }
      val label = arrow + "Entry " + formatPrice(pos.entry)
      val pnl = pos.caption()
      val tint =
        when {
          "—" in pnl -> ink
          "-" in pnl || "−" in pnl -> falling
          else -> rising
        }
      if (center in 0f..height.toFloat() && abs(center - cy) > 3 * d) {
        paint.color = wine
        paint.strokeWidth = d
        c.drawLine(right, cy, right + 5 * d, center, paint)
      }
      paint.color = ink
      c.drawRoundRect(1 * d, cy - 19 * d, right, cy + 19 * d, 8 * d, 8 * d, paint)
      paint.color = ivory
      fun fit(text: String, py: Float, size: Float) {
        paint.textSize = size * d
        if (paint.measureText(text) > right - 52 * d)
          paint.textSize *= ((right - 52 * d) / paint.measureText(text))
        c.drawText(text, 9 * d, py, paint)
      }
      fit(label, cy - 4 * d, 10f)
      paint.typeface = Typeface.DEFAULT_BOLD
      paint.color = tint
      c.drawRoundRect(6 * d, cy, right - 44 * d, cy + 17 * d, 4 * d, 4 * d, paint)
      paint.color = Color.WHITE
      fit(pnl, cy + 12.5f * d, 12f)
      paint.typeface = Typeface.DEFAULT
      paint.color = gold
      c.drawLine(right - 40 * d, cy - 12 * d, right - 40 * d, cy + 12 * d, paint)
      paint.color = ivory
      paint.strokeWidth = 1.7f * d
      for (sign in listOf(-1, 1)) c.drawLine(
        right - 26 * d,
        cy - sign * 6 * d,
        right - 14 * d,
        cy + sign * 6 * d,
        paint,
      )
      paint.strokeWidth = 1f
      hits.add(RectF(right - 42 * d, cy - 22 * d, right + 2 * d, cy + 22 * d) to pos)
    }
  }
}
