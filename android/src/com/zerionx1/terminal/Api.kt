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

class Api(context: Context) {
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

  private fun save(k: String, value: String) {
    val c = Cipher.getInstance("AES/GCM/NoPadding")
    c.init(Cipher.ENCRYPT_MODE, key())
    prefs
      .edit()
      .putString(k, Base64.encodeToString(c.iv + c.doFinal(value.toByteArray()), Base64.NO_WRAP))
      .commit()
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
  val config by lazy { request("/auth/mobile") as J }

  fun hasSession() = prefs.contains("refresh")

  @Synchronized
  fun clear() {
    prefs.edit().clear().commit()
    token = ""
    expiry = 0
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
    val result = request("/token?grant_type=$grant", payload, auth = true) as J
    val access = result.getString("access_token")
    save("refresh", result.getString("refresh_token"))
    prefs.edit().remove("pkce").apply()
    val consent =
      if (grant == "refresh_token") null
      else obj("adult" to true, "policies" to true, "version" to config.getString("version"))
    request("/auth/sync", obj("accessToken" to access, "consent" to consent))
    token = access
    expiry =
      System.currentTimeMillis() + minOf(result.optLong("expires_in", 3600), 3600) * 1000 - 90000
  }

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
    if (System.currentTimeMillis() > expiry)
      synchronized(this) { if (System.currentTimeMillis() > expiry) login() }
    return request(path, body, method)
  }

  private fun request(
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
    client.newCall(req.build()).execute().use {
      val j =
        runCatching { J(it.body!!.string()) }.getOrNull()
          ?: throw Failure("Server unavailable. Check your connection.")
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
          e?.str("code") ?: "",
        )
      return j.opt("data") ?: j
    }
  }
}
