package com.zerionx1.terminal

import android.app.*
import android.app.job.*
import android.content.*
import android.os.*

private const val JOB = 6182

fun scheduleInbox(ctx: Context) {
  if (!ctx.getSharedPreferences("ui", 0).getBoolean("background", true)) return
  val scheduler = ctx.getSystemService(JobScheduler::class.java)
  if (
    scheduler.getPendingJob(JOB)?.isPersisted != true &&
      ctx.getSystemService(NotificationManager::class.java).areNotificationsEnabled()
  ) {
    scheduler.schedule(
      JobInfo.Builder(JOB, ComponentName(ctx, InboxJob::class.java))
        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
        .setPersisted(true)
        .setPeriodic(900000L)
        .build()
    )
  }
}

fun cancelInbox(ctx: Context) {
  ctx.stopService(Intent(ctx, AlertSession::class.java))
  ctx.getSystemService(JobScheduler::class.java).cancel(JOB)
  ctx.getSystemService(NotificationManager::class.java).cancelAll()
}

class InboxJob : JobService() {
  private var active: JobParameters? = null

  override fun onStartJob(params: JobParameters): Boolean {
    active = params
    val api = Api.shared(this)
    val owner = api.sessionEpoch
    if (!api.hasSession() || AlertSession.active || AlertSession.visible) {
      active = null
      return false
    }
    Thread {
        val rows =
          runCatching { (api.call("/notifications/inbox") as J).opt("notifications").rows() }
            .getOrDefault(emptyList())
        Handler(Looper.getMainLooper()).post {
          if (active === params) {
            if (api.hasSession() && api.sessionEpoch == owner) postInbox(this, rows, 1200000L)
            active = null
            jobFinished(params, false)
          }
        }
      }
      .start()
    return true
  }

  override fun onStopJob(params: JobParameters): Boolean {
    active = null
    return false
  }
}

fun postInbox(ctx: Context, rows: List<J>, window: Long) =
  with(ctx) {
    val seen = getSharedPreferences("seen", 0)
    rows.take(10).forEach { r ->
      val id = r.str("opportunity_id").let { if (it.isNotBlank()) "idea:" + it else r.str("id") }
      if (id.isNotBlank() && r.str("read_at").isBlank() && !seen.getBoolean(id, false)) {

        val age =
          runCatching {
              System.currentTimeMillis() -
                java.time.Instant.parse(r.str("created_at")).toEpochMilli()
            }
            .getOrDefault(Long.MAX_VALUE)
        if (
          age in 0..window &&
            (Build.VERSION.SDK_INT < 33 ||
              checkSelfPermission("android.permission.POST_NOTIFICATIONS") == 0)
        ) {
          if (getSharedPreferences("declined", 0).getBoolean(r.str("opportunity_id"), false))
            return@forEach
          val nm = getSystemService(NotificationManager::class.java)
          val kind = r.str("kind").lowercase()
          val channel =
            when {
              id.startsWith("watch:") -> "ideas" to "Trade ideas"
              kind == "market-alert" -> "risk" to "Risk alerts"
              "opportunity" in kind || "idea" in kind -> "ideas" to "Trade ideas"
              "risk" in kind ||
                "limit" in kind ||
                kind in
                  setOf(
                    "daily-loss-threshold",
                    "stop-loss-triggered",
                    "target-reached",
                    "daily-target-reached",
                    "trailing-stop-suggestion",
                  ) -> "risk" to "Risk alerts"
              "order" in kind || "fill" in kind || "position" in kind ->
                "fills" to "Orders and fills"
              else -> return@forEach
            }
          if (!nm.areNotificationsEnabled()) return@forEach
          if (
            channel.first == "ideas" &&
              !id.startsWith("watch:") &&
              getSharedPreferences("idea-filter", 0).getBoolean("strict", false)
          ) {
            val plan = r.optJSONObject("event_data") ?: return@forEach
            if (
              plan.str("probabilityState") != "calibrated" ||
                plan.optInt("probabilitySample") < 40 ||
                !(plan.optDouble("probability") >= 90)
            )
              return@forEach
          }
          val expires = r.optJSONObject("event_data")?.str("expiresAt").orEmpty()
          if (
            channel.first == "ideas" &&
              expires.isNotBlank() &&
              runCatching {
                  java.time.Instant.parse(expires).toEpochMilli() <= System.currentTimeMillis()
                }
                .getOrDefault(true)
          )
            return@forEach
          if (seen.all.size > 512) seen.edit().clear().apply()
          seen.edit().putBoolean(id, true).apply()
          nm.createNotificationChannel(
            NotificationChannel(channel.first, channel.second, NotificationManager.IMPORTANCE_HIGH)
          )
          val tap =
            PendingIntent.getActivity(
              this,
              0,
              Intent(this, MainActivity::class.java)
                .setAction(
                  if (channel.first == "ideas") "com.zerionx1.ideas"
                  else "com.zerionx1.notifications"
                ),
              PendingIntent.FLAG_IMMUTABLE,
            )
          nm.notify(
            id.hashCode(),
            Notification.Builder(this, channel.first)
              .setSmallIcon(applicationInfo.icon)
              .setVisibility(Notification.VISIBILITY_PRIVATE)
              .setContentTitle(r.str("title"))
              .setContentText(r.str("body").take(140))
              .setStyle(Notification.BigTextStyle().bigText(r.str("body").take(350)))
              .setContentIntent(tap)
              .setAutoCancel(true)
              .build(),
          )
        }
      }
    }
  }
