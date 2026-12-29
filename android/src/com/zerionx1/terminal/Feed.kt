package com.zerionx1.terminal

import android.os.*
import java.time.Instant
import okhttp3.*
import org.json.JSONArray

data class Market(val id: String, val symbol: String, val kind: String)

val watch =
  listOf(
    Market("upstox:NSE_INDEX|Nifty 50", "NIFTY 50", "indian-index"),
    Market("upstox:NSE_INDEX|Nifty Bank", "BANKNIFTY", "indian-index"),
    Market("forex:XAUUSD", "XAUUSD", "forex"),
  ) +
    listOf("BTC", "ETH", "SOL").map { Market("coindcx:B-" + it + "_USDT", it + "/USDT", "crypto") }

data class Tick(val price: Double, val time: Long) {
  fun fresh() = price.isFinite() && price > 0 && System.currentTimeMillis() - time in -1000..19999
}

class Feed(val api: Api, val change: (String, Tick) -> Unit) {
  val ticks = mutableMapOf<String, Tick>()
  private val ui = Handler(Looper.getMainLooper())
  private var india: Call? = null
  @Volatile private var generation = 0
  private val sockets = mutableListOf<WebSocket>()
  private var ids = setOf<String>()

  fun stop() {
    generation++
    india?.cancel()
    ui.removeCallbacksAndMessages(null)
    sockets.forEach { it.cancel() }
    sockets.clear()
    ids = emptySet()
  }

  private val streamed = mutableMapOf<String, Long>()

  private fun emit(g: Int, id: String, q: Tick, stream: Boolean = true) {
    ui.post {
      if (g == generation && id in ids && q.fresh() && q.time >= (ticks[id]?.time ?: 0)) {
        if (stream) streamed[id] = SystemClock.elapsedRealtime()
        else if (SystemClock.elapsedRealtime() - (streamed[id] ?: -5000L) < 1200L) return@post
        ticks[id] = q
        change(id, q)
      }
    }
  }

  fun start(keys: Set<String>) {
    if (keys == ids) return
    stop()
    ids = keys
    val g = generation
    fun accept(row: J, stream: Boolean = true) {
      if (row.optBoolean("delayed", true)) return
      val id = row.str("instrumentId")
      val canonical = keys.firstOrNull { it.equals(id, true) } ?: return
      emit(
        g,
        canonical,
        Tick(row.optDouble("price"), Instant.parse(row.str("timestamp")).toEpochMilli()),
        stream,
      )
    }
    fun poll(group: List<String>) {
      if (g != generation || group.isEmpty()) return
      val india = group.first().contains("NSE_INDEX|")
      val now = java.time.ZonedDateTime.now(java.time.ZoneId.of("Asia/Kolkata"))
      val quick = india && now.dayOfWeek.value <= 5 && (now.hour * 60 + now.minute) in 555..929
      val missing =
        group.filter {
          System.currentTimeMillis() - (ticks[it]?.time ?: 0) > (if (quick) 800 else 1500)
        }
      if (missing.isEmpty()) {
        ui.postDelayed({ poll(group) }, if (quick) 450L else 1000L)
        return
      }
      Thread {
          val result = runCatching {
            api
              .call(
                "/markets/quotes?display=1&symbols=" +
                  android.net.Uri.encode(missing.joinToString(","))
              )
              .rows()
              .forEach { accept(it, false) }
          }
          ui.postDelayed(
            { poll(group) },
            if (result.isFailure) 3500L else if (quick) 700L else if (india) 30000L else 1300L,
          )
        }
        .start()
    }
    keys
      .groupBy { if (it.contains("NSE_INDEX|")) "indices" else it.substringBefore(':') }
      .values
      .forEach { poll(it) }
    fun connect(dcx: Boolean) {
      if (g != generation) return
      val url =
        if (dcx) "wss://stream.coindcx.com/socket.io/?EIO=3&transport=websocket" else api.streamUrl
      if (!url.startsWith("wss://")) return
      val listener =
        object : WebSocketListener() {
          override fun onOpen(ws: WebSocket, response: Response) {
            if (!dcx)
              ws.send(
                obj("type" to "subscribe", "instruments" to JSONArray(keys.toList())).toString()
              )
          }

          fun beat(ws: WebSocket) {
            ui.postDelayed({ if (g == generation && ws.send("2")) beat(ws) }, 18000)
          }

          override fun onMessage(ws: WebSocket, text: String) {
            runCatching {
              if (!dcx) {
                val f = J(text)
                when (f.str("type")) {
                  "quote" -> accept(f.getJSONObject("data"))
                  "snapshot" -> f.optJSONArray("data").rows().forEach { accept(it) }
                  else -> Unit
                }
              } else if (text.startsWith("40")) {
                keys
                  .filter { it.startsWith("coindcx") }
                  .forEach {
                    val channel =
                      it.substringAfter(':') +
                        if (it.startsWith("coindcx:")) "@trades" else "@trades-futures"
                    ws.send("42" + JSONArray().put("join").put(obj("channelName" to channel)))
                  }
                beat(ws)
              } else if (text.startsWith("42")) {
                val frame = JSONArray(text.drop(2))
                if (frame.getString(0) == "new-trade") {
                  val packet = J(frame.get(1).toString())
                  val row = if (packet.has("data")) J(packet.get("data").toString()) else packet
                  val prefix =
                    when (row.str("pr")) {
                      "spot" -> "coindcx:"
                      "f" -> "coindcx-futures:"
                      else -> return
                    }
                  emit(g, prefix + row.str("s"), Tick(row.getDouble("p"), row.getLong("T")))
                }
              } else if (text == "2") ws.send("3")
            }
          }

          fun retry(ws: WebSocket) {
            ui.post {
              if (g == generation && sockets.remove(ws)) ui.postDelayed({ connect(dcx) }, 2500)
            }
          }

          override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) = retry(ws)

          override fun onClosed(ws: WebSocket, code: Int, reason: String) = retry(ws)

          override fun onClosing(ws: WebSocket, code: Int, reason: String) {
            ws.close(1000, null)
          }
        }
      sockets.add(api.client.newWebSocket(Request.Builder().url(url).build(), listener))
    }
    fun startIndia() {
      if (g != generation) return
      val path =
        keys
          .filter { it.startsWith("upstox:") }
          .take(50)
          .joinToString("&") { "id=" + android.net.Uri.encode(it) }
      if (path.isEmpty()) return
      val call = api.india(path)
      india = call
      Thread {
          var wait = 2500L
          val connectedAt = SystemClock.elapsedRealtime()
          runCatching {
            call.execute().use { response ->
              if (!response.isSuccessful) {
                wait = 60000
                return@use
              }
              response.body!!.charStream().buffered().useLines { lines ->
                lines.forEach { line ->
                  if (line.startsWith("data: ")) runCatching { accept(J(line.drop(6))) }
                }
              }
            }
          }
          if (wait == 2500L && SystemClock.elapsedRealtime() - connectedAt > 45000L) wait = 0L
          ui.postDelayed({ startIndia() }, wait)
        }
        .start()
    }
    startIndia()
    if (api.streamUrl.startsWith("wss://")) connect(false)
    if (keys.any { it.startsWith("coindcx") }) connect(true)
  }
}
