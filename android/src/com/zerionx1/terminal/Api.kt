package com.zerionx1.terminal

import android.content.Context
import android.security.keystore.*
import android.util.Base64
import java.security.*
import java.util.concurrent.TimeUnit
import javax.crypto.*
import javax.crypto.spec.GCMParameterSpec
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.*

const val origin = "https://zerionx1.vercel.app"

typealias J = JSONObject

fun obj(vararg args: Pair<String, Any?>) = J().apply { args.forEach { put(it.first, it.second) } }

fun Any?.rows(): List<J> {
  val a =
    this as? JSONArray
      ?: (this as? J)?.let { it.optJSONArray("data") ?: it.optJSONArray("positions") }
      ?: return emptyList()
  return (0 until a.length()).mapNotNull { a.optJSONObject(it) }
}

fun J.str(k: String) = if (isNull(k)) "" else optString(k)

class Failure(val reason: String, val status: Int = 0, val code: String = "") : Exception(reason)

class Api private constructor(context: Context) {
  companion object {
    @Volatile private var instance: Api? = null

    fun shared(context: Context): Api =
      instance
        ?: synchronized(this) { instance ?: Api(context.applicationContext).also { instance = it } }
  }

  val client =
    OkHttpClient.Builder()
      .followRedirects(false)
      .retryOnConnectionFailure(false)
      .pingInterval(15, TimeUnit.SECONDS)
      .readTimeout(55, TimeUnit.SECONDS)
      .build()
  private val prefs = context.getSharedPreferences("session", 0)
  private val vault = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

  private fun key() =
    vault.getKey("session", null) as? SecretKey
      ?: KeyGenerator.getInstance("AES", "AndroidKeyStore")
        .apply {
          init(
            KeyGenParameterSpec.Builder(
                "session",
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
              )
              .setBlockModes("GCM")
              .setEncryptionPaddings("NoPadding")
              .build()
          )
        }
        .generateKey()

  private fun encrypted(value: String): String {
    val c = Cipher.getInstance("AES/GCM/NoPadding")
    c.init(Cipher.ENCRYPT_MODE, key())
    return Base64.encodeToString(c.iv + c.doFinal(value.toByteArray()), Base64.NO_WRAP)
  }

  private fun save(k: String, value: String) {
    if (!prefs.edit().putString(k, encrypted(value)).commit())
      throw Failure("Could not save a secure session on this device.")
  }

  private fun read(k: String): String {
    val b =
      Base64.decode(prefs.getString(k, null) ?: throw Failure("Sign in again"), Base64.DEFAULT)
    val c = Cipher.getInstance("AES/GCM/NoPadding")
    c.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, b, 0, 12))
    return String(c.doFinal(b, 12, b.size - 12))
  }

  @Volatile private var token = ""
  @Volatile private var expiry = 0L
  private val config by lazy {
    (request("/auth/mobile") as J).also {
      prefs.edit().putString("stream", it.str("stream")).apply()
    }
  }
  val streamUrl
    get() = prefs.getString("stream", "").orEmpty()

  fun currentAccess() = token

  fun eventsRequest(): Request {
    restore()
    val uri = android.net.Uri.parse(config.getString("url"))
    require(uri.scheme == "https" && uri.host?.endsWith(".supabase.co") == true)
    val endpoint =
      "wss://" +
        uri.host +
        "/realtime/v1/websocket?vsn=1.0.0&apikey=" +
        android.net.Uri.encode(config.getString("key"))
    return Request.Builder().url(endpoint).build()
  }

  @Volatile
  var sessionEpoch = 0L
    private set

  fun hasSession() = prefs.contains("refresh")

  @Synchronized
  fun clear() {
    sessionEpoch++
    prefs.edit().clear().commit()
    token = ""
    expiry = 0
  }

  @Synchronized
  fun restore() {
    if (token.isNotBlank() && expiry > System.currentTimeMillis()) return
    val until = prefs.getLong("until", 0)
    if (until > System.currentTimeMillis() && prefs.contains("access")) {
      val cached = runCatching { read("access") }.getOrNull()
      if (!cached.isNullOrBlank()) {
        token = cached
        expiry = until
        return
      }
    }
    if (!hasSession()) throw Failure("Sign in again.", 401, "SESSION_REVOKED")
    login()
  }

  fun authorize(): String {
    val v = java.util.UUID.randomUUID().toString() + java.util.UUID.randomUUID().toString()
    save("pkce", v)
    val challenge =
      Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(v.toByteArray()), 11)
    return config.getString("url") +
      "/auth/v1/authorize?provider=google&redirect_to=" +
      android.net.Uri.encode("$origin/auth/callback") +
      "&code_challenge_method=s256&code_challenge=" +
      challenge
  }

  fun register(email: String, password: String, name: String) {
    request(
      "/signup",
      obj(
        "email" to email,
        "password" to password,
        "data" to
          obj(
            "full_name" to name,
            "terms_accepted" to true,
            "privacy_accepted" to true,
            "age_confirmed" to true,
          ),
      ),
      auth = true,
    )
  }

  @Synchronized
  fun login(code: String? = null, email: String? = null, password: String? = null) {
    val grant =
      when {
        code != null -> "pkce"
        email != null -> "password"
        else -> "refresh_token"
      }
    val payload =
      when (grant) {
        "pkce" -> obj("auth_code" to code, "code_verifier" to read("pkce"))
        "password" -> obj("email" to email, "password" to password)
        else -> obj("refresh_token" to read("refresh"))
      }
    val result =
      try {
        request("/token?grant_type=$grant", payload, auth = true) as J
      } catch (f: Failure) {
        if (
          grant == "refresh_token" &&
            f.status in listOf(400, 401, 403) &&
            (f.code in
              listOf(
                "refresh_token_not_found",
                "refresh_token_already_used",
                "session_not_found",
                "session_expired",
                "user_banned",
              ) || f.reason.contains("invalid refresh token", true))
        ) {
          clear()
          throw Failure("Your session expired. Sign in again.", 401, "SESSION_REVOKED")
        }
        throw f
      }
    val access = result.getString("access_token")
    val rotated = encrypted(result.getString("refresh_token"))
    // Persist a rotated refresh credential before a potentially flaky sync.
    if (
      grant == "refresh_token" &&
        !prefs.edit().putString("refresh", rotated).remove("access").remove("until").commit()
    )
      throw Failure("Could not save the refreshed session.")
    val consent =
      if (grant == "refresh_token") null
      else obj("adult" to true, "policies" to true, "version" to config.getString("version"))
    request("/auth/sync", obj("accessToken" to access, "consent" to consent))
    val until =
      System.currentTimeMillis() + minOf(result.optLong("expires_in", 3600), 3600) * 1000 - 90000
    if (
      !prefs
        .edit()
        .putString("access", encrypted(access))
        .putString("refresh", rotated)
        .remove("pkce")
        .putLong("until", until)
        .commit()
    )
      throw Failure("Could not save the session.")
    token = access
    expiry = until
  }

  fun oandaStream(path: String) =
    client.newCall(
      Request.Builder()
        .url("$origin/api$path&stream=1")
        .header("Cookie", "zerion_access_token=" + token)
        .header("Accept-Encoding", "identity")
        .build()
    )

  fun india(query: String) =
    client.newCall(
      Request.Builder()
        .url("$origin/api/markets/stream?" + query)
        .header("Cookie", "zerion_access_token=" + token)
        .header("Accept", "text/event-stream")
        .header("Accept-Encoding", "identity")
        .build()
    )

  fun call(
    path: String,
    body: J? = null,
    method: String = if (body == null) "GET" else "POST",
  ): Any {
    if (System.currentTimeMillis() > expiry) restore()
    val used = token
    try {
      return request(path, body, method)
    } catch (f: Failure) {
      // Only a first-party auth failure may trigger a rotation. Never replay a write.
      if (
        f.status != 401 ||
          f.code !in listOf("AUTH", "UNAUTHENTICATED", "AUTH_REQUIRED", "UNAUTHORIZED")
      )
        throw f
      synchronized(this) { if (token == used && hasSession()) login() }
      if (method != "GET")
        throw Failure("Session refreshed. Check order history before submitting again.")
      return request(path)
    }
  }

  private fun request(
    path: String,
    body: J? = null,
    method: String = if (body == null) "GET" else "POST",
    auth: Boolean = false,
  ): Any {
    val safe = method == "GET" && !auth
    for (attempt in 0..1) {
      try {
        return exchange(path, body, method, auth)
      } catch (e: java.io.IOException) {
        if (!safe || attempt > 0)
          throw Failure(
            if (safe) "Could not reach the server. Pull down to retry."
            else if (
              path.contains("trade") || path.contains("positions") || path.endsWith("/approve")
            )
              "Order status unknown. Check your broker and order history before retrying."
            else "No server response. Please retry."
          )
      } catch (f: Failure) {
        if (!safe || attempt > 0 || f.status !in listOf(502, 503, 504)) throw f
      }
      Thread.sleep(320)
    }
    throw Failure("Temporary service interruption.")
  }

  private fun exchange(
    path: String,
    body: J? = null,
    method: String = if (body == null) "GET" else "POST",
    auth: Boolean = false,
  ): Any {
    val req =
      Request.Builder()
        .url(if (auth) config.getString("url") + "/auth/v1" + path else "$origin/api$path")
    if (auth) req.header("apikey", config.getString("key"))
    else if (token.isNotEmpty()) req.header("Cookie", "zerion_access_token=" + token)
    req
      .header("Origin", origin)
      .method(method, body?.toString()?.toRequestBody("application/json".toMediaType()))
    val call = client.newCall(req.build())
    call
      .timeout()
      .timeout(
        if (path.startsWith("/ai/chat") || path.contains("scan-now")) 60L
        else if (path == "/auth/mobile") 7L else if (method == "GET") 20L else 45L,
        TimeUnit.SECONDS,
      )
    call.execute().use {
      val j =
        runCatching { J(it.body!!.string()) }.getOrNull()
          ?: throw Failure("Service unavailable (HTTP ${it.code}). Try again shortly.", it.code)
      val e = j.optJSONObject("error")
      if (!it.isSuccessful || !j.optBoolean("ok", true))
        throw Failure(
          (e?.str("message")
              ?: j.optString(
                "msg",
                j.optString("error_description", j.optString("error", "Request failed")),
              ))
            .take(200),
          it.code,
          e?.str("code") ?: j.str("error_code"),
        )
      return j.opt("data") ?: j
    }
  }
}
