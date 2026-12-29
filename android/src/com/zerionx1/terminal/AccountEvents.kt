package com.zerionx1.terminal

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import okhttp3.*
import org.json.JSONArray

/** Lifecycle bound. Signals invalidate the inbox, they never authorize an order. */
class AccountEvents(private val api: Api, private val changed: (String) -> Unit) {
  private val ui = Handler(Looper.getMainLooper())
  private var running = false
  private var channel: WebSocket? = null
  private var generation = 0
  private var attempts = 0
  private var serial = 0L
  private var lastReply = 0L
  private var lastAccess = ""
  private val topic = "realtime:zerion-refresh"
  var joined = false
    private set

  fun start() {
    if (running) return
    running = true
    connect(++generation)
  }

  fun stop() {
    lastAccess = ""
    running = false
    generation++
    ui.removeCallbacksAndMessages(null)
    channel?.cancel()
    channel = null
    joined = false
    attempts = 0
  }

  private fun reconnect(g: Int) {
    if (g != generation || !running) return
    channel?.cancel()
    channel = null
    joined = false
    val next = ++generation
    ui.postDelayed(
      { connect(next) },
      (1000L shl (attempts++).coerceAtMost(5)) + java.util.Random().nextInt(450),
    )
  }

  private fun send(event: String, payload: J = J(), target: String = topic): Boolean =
    channel?.send(
      obj("topic" to target, "event" to event, "payload" to payload, "ref" to (++serial).toString())
        .toString()
    ) == true

  private fun heartbeat(g: Int) {
    if (g != generation) return
    val refreshed = api.currentAccess()
    if (refreshed != lastAccess && refreshed.isNotBlank()) {
      if (!send("access_token", obj("access_token" to refreshed))) {
        reconnect(g)
        return
      }
      lastAccess = refreshed
    }
    if (SystemClock.elapsedRealtime() - lastReply > 48000 || !send("heartbeat", J(), "phoenix")) {
      reconnect(g)
      return
    }
    ui.postDelayed({ heartbeat(g) }, 20000L)
  }

  private fun connect(g: Int) {
    if (g != generation || !running) return
    Thread {
        val req = runCatching { api.eventsRequest() }.getOrNull()
        ui.post {
          if (g != generation) return@post
          if (req == null) {
            reconnect(g)
            return@post
          }
          channel =
            api.client.newWebSocket(
              req,
              object : WebSocketListener() {
                override fun onOpen(ws: WebSocket, response: Response) {
                  ui.post opened@{
                    if (g != generation) return@opened
                    lastReply = SystemClock.elapsedRealtime()
                    val change =
                      obj("event" to "*", "schema" to "public", "table" to "zerion_refresh")
                    val config =
                      obj(
                        "broadcast" to obj("self" to false),
                        "presence" to obj("key" to ""),
                        "postgres_changes" to JSONArray().put(change),
                      )
                    val access = api.currentAccess()
                    lastAccess = access
                    if (
                      access.isBlank() ||
                        !send("phx_join", obj("config" to config, "access_token" to access))
                    )
                      reconnect(g)
                    else ui.postDelayed({ heartbeat(g) }, 20000L)
                  }
                }

                override fun onMessage(ws: WebSocket, text: String) {
                  val frame = runCatching { J(text) }.getOrNull() ?: return
                  ui.post receive@{
                    if (g != generation) return@receive
                    lastReply = SystemClock.elapsedRealtime()
                    if (frame.str("topic") != topic) return@receive
                    val payload = frame.optJSONObject("payload") ?: return@receive
                    when (frame.str("event")) {
                      "phx_error",
                      "phx_close" -> reconnect(g)
                      "phx_reply" -> if (payload.str("status") != "ok") reconnect(g)
                      "system" ->
                        if (payload.str("status") == "ok") {
                          joined = true
                          attempts = 0
                          changed("sync")
                        } else reconnect(g)
                      "postgres_changes" -> {
                        val record = payload.optJSONObject("data")?.optJSONObject("record")
                        when (val kind = record?.str("topic")) {
                          "inbox",
                          "idea",
                          "broker" -> changed(kind)
                        }
                      }
                    }
                  }
                }

                override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) {
                  ui.post { reconnect(g) }
                }

                override fun onClosing(ws: WebSocket, code: Int, reason: String) {
                  ui.post { reconnect(g) }
                }

                override fun onClosed(ws: WebSocket, code: Int, reason: String) {
                  ui.post { reconnect(g) }
                }
              },
            )
        }
      }
      .start()
  }
}
