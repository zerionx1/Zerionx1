package com.zerionx1.terminal

import android.app.*
import android.content.Intent
import android.os.*

/** Up to five user-started hours of background alert sync. Only reads the authenticated inbox. */
class AlertSession : Service() {
  companion object {
    var active = false
      private set

    var visible = false
      set(value) {
        field = value
        current?.connection()
      }

    private var current: AlertSession? = null
  }

  private val api by lazy { Api.shared(this) }
  private val ui = Handler(Looper.getMainLooper())
  private val sync = Runnable { refresh() }
  private val events by lazy {
    AccountEvents(api) {
      if (it != "broker") {
        ui.removeCallbacks(sync)
        ui.postDelayed(sync, 400)
      }
    }
  }
  private var loading = false
  private var dirty = false
  private var owner = 0L
  private var deadline = 0L
  private val clock =
    object : Runnable {
      override fun run() {
        if (!valid()) {
          stopSelf()
          return
        }
        if (!visible) refresh()
        ui.postDelayed(this, if (events.joined) 45000L else 15000L)
      }
    }

  private fun valid() =
    current === this &&
      SystemClock.elapsedRealtime() < deadline &&
      api.hasSession() &&
      api.sessionEpoch == owner &&
      getSystemService(NotificationManager::class.java).areNotificationsEnabled()

  private fun connection() {
    if (visible) events.stop() else if (valid()) events.start()
  }

  private fun refresh() {
    if (!valid()) {
      stopSelf()
      return
    }
    if (visible) return
    if (loading) {
      dirty = true
      return
    }
    loading = true
    Thread {
        val result = runCatching {
          (api.call("/notifications/inbox") as J).opt("notifications").rows()
        }
        ui.post {
          loading = false
          if (current !== this@AlertSession) return@post
          if (!valid()) {
            stopSelf()
            return@post
          }
          if (!visible) result.onSuccess { postInbox(this@AlertSession, it, 1200000L) }
          if (dirty) {
            dirty = false
            ui.postDelayed(sync, 600)
          }
        }
      }
      .start()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == "stop") {
      stopSelf()
      return START_NOT_STICKY
    }
    if (active) return START_NOT_STICKY
    val nm = getSystemService(NotificationManager::class.java)
    val channel = "alert-session"
    nm.createNotificationChannel(
      NotificationChannel(channel, "Live alert session", NotificationManager.IMPORTANCE_LOW)
    )
    val stop =
      PendingIntent.getService(
        this,
        5,
        Intent(this, AlertSession::class.java).setAction("stop"),
        PendingIntent.FLAG_IMMUTABLE,
      )
    val open =
      PendingIntent.getActivity(
        this,
        6,
        Intent(this, MainActivity::class.java).setAction("com.zerionx1.notifications"),
        PendingIntent.FLAG_IMMUTABLE,
      )
    val notification =
      Notification.Builder(this, channel)
        .setSmallIcon(applicationInfo.icon)
        .setContentTitle("Zerion live alerts")
        .setContentText("Trade ideas, fills and risk alerts · 5 hours")
        .setContentIntent(open)
        .setOngoing(true)
        .setVisibility(Notification.VISIBILITY_PRIVATE)
        .addAction(Notification.Action.Builder(null, "Stop", stop).build())
        .build()
    try {
      startForeground(6812, notification)
    } catch (_: RuntimeException) {
      stopSelf()
      return START_NOT_STICKY
    }
    owner = api.sessionEpoch
    deadline = SystemClock.elapsedRealtime() + 18000000L
    current = this
    active = true
    connection()
    ui.post(clock)
    ui.postDelayed({ stopSelf() }, 18000000L)
    return START_NOT_STICKY
  }

  override fun onBind(intent: Intent?) = null

  override fun onTimeout(startId: Int, fgsType: Int) {
    stopSelf()
  }

  override fun onDestroy() {
    current = null
    active = false
    ui.removeCallbacksAndMessages(null)
    events.stop()
    stopForeground(STOP_FOREGROUND_REMOVE)
    super.onDestroy()
  }
}
