package com.zerionx1.terminal

import android.app.*
import android.content.*
import android.graphics.*
import android.net.Uri
import android.os.*
import android.text.InputType
import android.view.*
import android.widget.*
import java.util.UUID
import kotlin.math.*
import org.json.JSONArray

class MainActivity : Activity() {
  private val api by lazy { Api.shared(applicationContext) }
  private val ui = Handler(Looper.getMainLooper())
  private val updates = mutableListOf<() -> Unit>()
  private val feed by lazy {
    Feed(api) { id, q ->
      if (id.equals(selected.id, true)) chart?.tick(q)
      if (!pending) {
        pending = true
        window.decorView.postOnAnimation {
          pending = false
          updates.toList().forEach { it() }
        }
      }
    }
  }
  private var foreground = false
  private val inboxSignal = Runnable { if (signed && foreground) pollAlerts(rev) }
  private val events by lazy {
    AccountEvents(api) { topic ->
      if (signed && foreground) {
        if (topic == "broker" && page == "Brokers" && awaitingBroker) render()
        if (topic == "idea" && page == "Ideas" && !busy) {
          // Never discard a quantity being edited or invalidate an open confirmation.
          notice.text = "New setup available  ·  Tap to refresh"
          notice.visibility = View.VISIBLE
          notice.setOnClickListener { refresh() }
        }
        ui.removeCallbacks(inboxSignal)
        ui.postDelayed(inboxSignal, 450)
      }
    }
  }
  private var awaitingBroker = false
  private var retryCount = 0
  private var pending = false
  private var chart: Candles? = null
  private var selected = watch.first()
  private var tf = 5
  private var page = "Home"
  private var mode = "paper"
  private var signed = false
  private var rev = 0
  private var busy = false
  private var extra = setOf<String>()
  private lateinit var list: LinearLayout
  private lateinit var notice: TextView
  private var image: String? = null
  private var prompt = ""
  private val label
    get() = if (mode == "paper") "Paper" else "Real"

  private fun dp(i: Int) = i.dp(this)

  private fun LinearLayout.place(v: View, weight: Float = 0f) {
    val row = orientation == 0
    val params = LinearLayout.LayoutParams(if (weight > 0) 0 else if (row) -2 else -1, -2, weight)
    if (childCount > 0 && !(!row && childCount == 1 && getChildAt(0).visibility == View.GONE)) {
      if (row) params.marginStart = dp(6) else params.topMargin = dp(if (this === list) 12 else 8)
    }
    addView(v, params)
  }

  private fun box(horizontal: Boolean = false) =
    LinearLayout(this).apply {
      clipChildren = false
      clipToPadding = false
      orientation = if (horizontal) 0 else 1
      gravity = Gravity.CENTER_VERTICAL
    }

  private fun LinearLayout.row(block: LinearLayout.() -> Unit) {
    place(box(true).apply(block))
  }

  private fun LinearLayout.chips(block: LinearLayout.() -> Unit) {
    place(
      HorizontalScrollView(this@MainActivity).apply {
        isHorizontalScrollBarEnabled = false
        addView(box(true).apply(block))
      }
    )
  }

  private fun card(block: LinearLayout.() -> Unit): LinearLayout {
    val v =
      box().apply {
        finishAs(Finish.PANEL)
        setPadding(dp(16), dp(16), dp(16), dp(16))
      }
    list.place(v)
    v.block()
    return v
  }

  private fun LinearLayout.txt(
    s: String,
    size: Int = 14,
    bold: Boolean = false,
    w: Float = 0f,
  ): TextView {
    val v =
      TextView(this@MainActivity).apply {
        text = s
        textSize = size.toFloat()
        setTextColor(ink)
        typeface = Typeface.create(if (bold) "sans-serif-medium" else "sans-serif", 0)
        setLineSpacing(dp(2).toFloat(), 1f)
      }
    place(v, w)
    return v
  }

  private fun LinearLayout.btn(s: String, on: Boolean = false, w: Float = 0f, action: () -> Unit) =
    txt(s, 13, true, w).apply {
      minHeight = dp(44)
      gravity = Gravity.CENTER
      setPadding(dp(10), dp(5), dp(10), dp(5))
      finishAs(if (on) Finish.ACTIVE else Finish.KEY)
      isFocusable = true
      setTextColor(if (on) ivory else ink)
      setOnClickListener { action() }
    }

  private fun LinearLayout.field(
    h: String,
    numeric: Boolean = false,
    secret: Boolean = false,
    w: Float = 0f,
  ): EditText {
    val v =
      EditText(this@MainActivity).apply {
        hint = h
        setSingleLine()
        textSize = 15f
        setTextColor(ink)
        setHintTextColor(wine)
        finishAs(Finish.INPUT)
        minHeight = dp(48)
        setPadding(dp(12), dp(8), dp(12), dp(8))
        inputType =
          when {
            numeric -> 8194
            secret -> 129
            else -> InputType.TYPE_CLASS_TEXT
          }
        typeface = Typeface.create("sans-serif", 0)
      }
    place(v, w)
    return v
  }

  private fun message(s: String) {
    notice.text = s
    notice.visibility = View.VISIBLE
    Toast.makeText(this, s, Toast.LENGTH_LONG).show()
  }

  private fun <T> task(
    work: () -> T,
    error: (String) -> Unit = { message(it) },
    done: (T) -> Unit,
  ) {
    val v = rev
    Thread {
        val result = runCatching(work)
        ui.post {
          if (rev == v && !isDestroyed)
            result.fold(done) { e ->
              if (e is Failure && e.code == "SESSION_REVOKED" && signed) {
                signed = false
                feed.stop()
                feed.ticks.clear()
                resetChat()
                cancelInbox(this)
                managing = ""
                tickets.clear()
                drawings.clear()
                lastAction = ""
                section = "Active"
                lots.clear()
                selected = watch.first()
                mode = "paper"
                stack.clear()
                page = "Home"
                expanded = false
                render()
              }
              error(
                (e as? Failure)?.reason
                  ?: if (e is org.json.JSONException || e is ClassCastException)
                    "The provider returned incomplete data. Refresh this screen."
                  else "Could not complete this request. Try again."
              )
            }
        }
      }
      .start()
  }

  private fun open(url: String) {
    runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
      .onFailure { message("No sign-in browser available") }
  }

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    setContentView(LaunchArt(this))
    ui.postDelayed(
      { if (!isFinishing && rev == 0) begin(intent) },
      if (android.animation.ValueAnimator.areAnimatorsEnabled()) 1300 else 1,
    )
  }

  override fun onNewIntent(i: Intent) {
    super.onNewIntent(i)
    setIntent(i)
    begin(i)
  }

  private fun begin(i: Intent) {
    stack.clear()
    expanded = false
    page =
      when (i.action) {
        "com.zerionx1.charts" -> "Chart"
        "com.zerionx1.positions" -> "P&L"
        "com.zerionx1.ideas" -> "Ideas"
        "com.zerionx1.notifications" -> "Alerts"
        else -> "Home"
      }
    if (i.data?.scheme == "com.zerionx1.terminal" && i.data?.host == "brokers") page = "Brokers"
    val code =
      i.data
        ?.takeIf { it.scheme == "com.zerionx1.terminal" && it.host == "auth" }
        ?.getQueryParameter("code")
    if (i.data?.host == "brokers" && i.data?.getQueryParameter("connected") == "upstox") {
      upstoxExpired = false
      awaitingBroker = false
    }
    if (signed) {
      render()
      if (i.data?.host == "brokers" && i.data?.getQueryParameter("error") != null)
        message(brokerProblem(i.data?.getQueryParameter("error").orEmpty()))
      return
    }
    if (code == null && !api.hasSession()) {
      render()
      return
    }
    restoring = true
    render()
    task(
      { if (code != null) api.login(code) else api.restore() },
      { reason ->
        restoring = false
        if (!api.hasSession()) {
          render()
          message(reason)
        } else {
          retryCount++
          render()
          val v = rev
          if (retryCount <= 4)
            ui.postDelayed(
              {
                if (rev == v && foreground && !signed && !restoring && api.hasSession())
                  begin(Intent())
              },
              1500L shl (retryCount - 1),
            )
        }
      },
    ) {
      retryCount = 0
      restoring = false
      signed = true
      render()
    }
  }

  private var restoring = false

  override fun onStop() {
    fxResume = fxCall != null
    fxCall?.cancel()
    fxCall = null
    foreground = false
    events.stop()
    AlertSession.visible = false
    super.onStop()
    feed.stop()
  }

  override fun onStart() {
    super.onStart()
    foreground = true
    AlertSession.visible = true
    if (signed) {
      offerSession()
      if (page == "OANDA" && fxResume) render()
      if (awaitingBroker && page == "Brokers") render()
      subscribe()
      events.start()
    } else if (!restoring && api.hasSession() && retryCount > 0) begin(Intent())
  }

  override fun onDestroy() {
    events.stop()
    rev++
    ui.removeCallbacksAndMessages(null)
    feed.stop()
    super.onDestroy()
  }

  private val stack = mutableListOf<String>()
  private var expanded = false
  private var masked = false
  private val tabs = listOf("Home", "Chart", "Strategies", "P&L")
  private val titles =
    mapOf(
      "Chart" to "Charts",
      "P&L" to "Positions",
      "Options" to "Option chain",
      "Ideas" to "Trade ideas",
      "Risk" to "Risk limits",
      "History" to "Trade history",
      "Zerion AI" to "Alex",
      "Account" to "My account",
    )

  private fun title(p: String) = titles[p] ?: p

  private fun loading(target: LinearLayout): View {
    val v = box()
    for (i in 0..2) v.addView(
      View(this).apply { finishAs(Finish.KEY) },
      LinearLayout.LayoutParams(if (i == 0) dp(118) else -1, dp(if (i == 0) 14 else 42)).apply {
        topMargin = dp(10)
      },
    )
    target.place(v)
    return v
  }

  private fun back() {
    if (page == "Zerion AI" && aiBusy) {
      moveTaskToBack(true)
      return
    }
    if (expanded) {
      requestedOrientation = -1
      expanded = false
      render()
      return
    }
    if (!signed || page == "Home") {
      moveTaskToBack(true)
      return
    }
    page = stack.removeLastOrNull() ?: "Home"
    render()
  }

  @Deprecated("Android back") override fun onBackPressed() = back()

  private fun go(p: String) {
    if (expanded) requestedOrientation = -1
    if (page == "Zerion AI" && aiBusy) {
      message("Waiting for the reply. You can leave after it is saved.")
      return
    }
    if (p == "Home") stack.clear()
    else if (p != page) {
      if (p in tabs) stack.clear() else stack.add(page)
    }
    expanded = false
    page = p
    render()
  }

  private fun LinearLayout.icon(key: String, action: () -> Unit) =
    txt("").apply {
      contentDescription = key
      minWidth = dp(44)
      minHeight = dp(44)
      gravity = Gravity.CENTER
      val g = Glyph(context, key, ink, 22)
      setCompoundDrawables(g, null, null, null)
      setPadding(dp(11), 0, dp(11), 0)
      setOnClickListener { action() }
      isFocusable = true
    }

  private fun LinearLayout.tile(
    key: String,
    caption: String,
    active: Boolean = false,
    nav: Boolean = false,
  ) {
    btn(caption, active, 1f) { go(key) }
      .apply {
        if (nav && !active) background = null
        val g = Glyph(context, key, if (active) ivory else wine, if (nav) 21 else 23)
        setCompoundDrawables(null, g, null, null)
        compoundDrawablePadding = dp(5)
        textSize = if (nav) 12f else 13f
        setPadding(dp(1), dp(8), dp(1), dp(8))
        minHeight = dp(if (nav) 56 else 72)
        isSelected = active
        setAutoSizeTextTypeUniformWithConfiguration(
          10,
          if (nav) 12 else 13,
          1,
          android.util.TypedValue.COMPLEX_UNIT_SP,
        )
        maxLines = 1
      }
  }

  private fun LinearLayout.divider() {
    place(
      View(context).apply {
        setBackgroundColor(rose)
        minimumHeight = dp(1)
      }
    )
  }

  private fun menu() {
    val dialog = Dialog(this, android.R.style.Theme_Material_Light_NoActionBar)
    val panel =
      box().apply {
        gravity = Gravity.TOP
        setPadding(dp(20), dp(22), dp(20), dp(30))
        row {
          txt("Zerion X1", 23, true, 1f)
          icon("Close") { dialog.dismiss() }
        }
        for ((heading, links) in
          listOf(
            "Workspace" to listOf("Home", "Account", "Brokers", "Alerts"),
            "Markets" to listOf("Chart", "Markets", "Options", "Watchlist"),
            "Trading" to listOf("P&L", "History", "Risk", "Journal"),
            "Research" to listOf("Zerion AI", "Ideas", "Strategies", "Backtests"),
          )) {
          divider()
          txt(heading.uppercase(), 12, true).apply {
            letterSpacing = .12f
            setTextColor(wine)
          }
          for (key in links) btn(title(key), key == page) {
              dialog.dismiss()
              go(key)
            }
            .apply {
              if (key != page) background = null
              gravity = Gravity.CENTER_VERTICAL
              textSize = 16f
              setCompoundDrawables(
                Glyph(context, key, if (key == page) ivory else wine),
                null,
                null,
                null,
              )
              compoundDrawablePadding = dp(16)
            }
        }
      }
    dialog.setContentView(
      ScrollView(this).apply {
        finishAs(Finish.DESK)
        addView(panel)
      }
    )
    dialog.setCanceledOnTouchOutside(true)
    dialog.window?.apply {
      setGravity(Gravity.START)
      setLayout(min(dp(324), (resources.displayMetrics.widthPixels * .88).toInt()), -1)
      addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
      setDimAmount(.32f)
    }
    dialog.show()
  }

  private fun header() =
    box(true).apply {
      setPadding(dp(7), dp(8), dp(7), dp(8))
      finishAs(Finish.BAR)
      if (signed) icon("Menu") { menu() }
      val logo =
        ImageView(context).apply {
          setImageResource(resources.getIdentifier("mark", "drawable", packageName))
          contentDescription = "Zerion X1 home"
          if (signed) setOnClickListener { go("Home") }
        }
      addView(logo, LinearLayout.LayoutParams(dp(34), dp(34)))
      if (!signed || resources.configuration.screenWidthDp >= 360)
        txt(if (signed) "Zerion" else "Zerion X1", 18, true, 1f).apply {
          maxLines = 1
          setAutoSizeTextTypeUniformWithConfiguration(
            11,
            18,
            1,
            android.util.TypedValue.COMPLEX_UNIT_SP,
          )
        }
      else addView(Space(context), LinearLayout.LayoutParams(0, 1, 1f))
      if (signed) {
        for (m in listOf("paper", "live")) btn(if (m == "paper") "Paper" else "Real", mode == m) {
            if (m != mode) {
              mode = m
              render()
            }
          }
          .apply {
            isSelected = mode == m
            minWidth = dp(55)
          }
        icon("Alerts") { go("Alerts") }
      }
    }

  private fun home() {
    positions(true)
    list.txt("Quick actions", 18, true)
    list.row {
      tile("Options", "Options")
      tile("Zerion AI", "Alex")
      tile("History", "History")
    }
    list.row {
      tile("Risk", "Risk limits")
      tile("Chart", "Charts")
      tile("Strategies", "Strategies")
    }
    list.row {
      txt("Market watch", 18, true, 1f)
      btn("Watchlist") { go("Watchlist") }
    }
    list.btn("OANDA  ·  Forex & metals") { go("OANDA") }
    marketRows(watch)
    plotCard(true)
    list.row {
      btn("Trade ideas", true, 1f) { go("Ideas") }
      btn("Brokers", w = 1f) { go("Brokers") }
    }
  }

  private fun marketRows(items: List<Market>) {
    card {
      items.forEachIndexed { i, m ->
        if (i > 0) divider()
        row {
          minimumHeight = dp(44)
          txt(m.symbol + " · " + currency(m), 14, true, 1f)
          price(m)
          txt("›", 21, true).setTextColor(wine)
          setOnClickListener {
            selected = m
            go("Chart")
          }
        }
      }
    }
  }

  private fun subscribe() {
    if (signed && foreground && !isDestroyed)
      feed.start(watch.map { it.id }.toSet() + selected.id + extra)
  }

  private fun LinearLayout.check(textLabel: String) =
    CheckBox(this@MainActivity).apply {
      text = textLabel
      textSize = 14f
      minHeight = dp(46)
      setTextColor(ink)
      buttonTintList = android.content.res.ColorStateList.valueOf(wine)
      setPadding(dp(6), dp(3), 0, dp(3))
      this@check.place(this)
    }

  private fun LinearLayout.legal() {
    chips {
      for ((title, path) in
        listOf(
          "Terms" to "terms",
          "Privacy" to "privacy",
          "Risk disclosure" to "risk-disclosure",
        )) {
        txt(title, 13, true).apply {
          minHeight = dp(44)
          gravity = Gravity.CENTER
          setPadding(dp(7), 0, dp(7), 0)
          setTextColor(wine)
          paintFlags = paintFlags or Paint.UNDERLINE_TEXT_FLAG
          setOnClickListener { open(origin + "/legal/" + path) }
        }
      }
    }
  }

  private var signup = false

  private fun authenticate() {
    val canChoose = !restoring && !api.hasSession()
    list.row {
      addView(
        ImageView(context).apply {
          setImageResource(resources.getIdentifier("mark", "drawable", packageName))
          contentDescription = "Zerion X1"
        },
        LinearLayout.LayoutParams(dp(32), dp(32)),
      )
      txt("Zerion X1", 16, true, 1f)
      if (canChoose)
        for (up in listOf(false, true)) {
          txt(if (up) "Sign up" else "Sign in", 14, true).apply {
            minHeight = dp(44)
            gravity = Gravity.CENTER
            setPadding(dp(8), 0, dp(8), 0)
            setTextColor(if (signup == up) wine else ink)
            if (signup == up) paintFlags = paintFlags or Paint.UNDERLINE_TEXT_FLAG
            isSelected = signup == up
            setOnClickListener {
              if (signup != up) {
                signup = up
                render()
              }
            }
          }
        }
    }
    val hero = FrameLayout(this)
    hero.addView(WelcomeArt(this, signup), FrameLayout.LayoutParams(-1, -1))
    hero.addView(
      box().apply {
        setPadding(dp(19), dp(15), dp(19), dp(10))
        txt("WORKSPACE ACCESS", 10, true).apply {
          letterSpacing = .18f
          setTextColor(gold)
        }
        txt(if (signup) "Create an account" else "Welcome back", 31).apply {
          typeface = Typeface.SERIF
          setTextColor(ivory)
        }
        txt(
            if (signup) "Set up your trading desk and start in Paper."
            else "Sign in to follow your markets and manage your trades.",
            14,
          )
          .apply {
            setTextColor(ivory)
            setPadding(0, 0, dp(30), 0)
          }
        txt("Terms & Privacy   ↗", 12, true).apply {
          setTextColor(gold)
          minHeight = dp(38)
          gravity = Gravity.CENTER_VERTICAL
          setOnClickListener {
            AlertDialog.Builder(this@MainActivity)
              .setTitle("Account policies")
              .setItems(arrayOf("Terms and conditions", "Privacy policy", "Risk disclosure")) { _, i
                ->
                open(origin + "/legal/" + listOf("terms", "privacy", "risk-disclosure")[i])
              }
              .show()
          }
        }
      },
      FrameLayout.LayoutParams(-1, -2),
    )
    list.place(hero)
    if (restoring) {
      card {
        txt("Opening your account…", 16, true)
        place(
          ProgressBar(context, null, android.R.attr.progressBarStyleHorizontal).apply {
            isIndeterminate = true
          }
        )
      }
      return
    }
    if (api.hasSession()) {
      card {
        txt("Your session is saved", 19, true)
        txt(
          if (retryCount <= 4) "Reconnecting securely…"
          else "The server hasn’t responded. Your account is still saved on this device."
        )
        btn("Retry now", true) {
          retryCount = 0
          begin(Intent())
        }
        btn("Use a different account") {
          confirm("Sign out on this device?", "Your positions will remain open.") { signOut() }
        }
      }
      return
    }
    list.apply {
      val name =
        if (signup) {
          txt("Full name", 13, true)
          field("Your name")
        } else null
      txt("Email address", 13, true)
      val email =
        field("you@example.com").apply {
          inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS
          setAutofillHints(View.AUTOFILL_HINT_USERNAME)
        }
      txt("Password", 13, true)
      val pass =
        field("Enter password", secret = true).apply {
          setAutofillHints(View.AUTOFILL_HINT_PASSWORD)
        }
      pass.imeOptions = android.view.inputmethod.EditorInfo.IME_ACTION_DONE
      row {
        if (!signup)
          txt("Forgot password?", 13, true, 1f).apply {
            minHeight = dp(40)
            gravity = Gravity.CENTER_VERTICAL
            setTextColor(wine)
            setOnClickListener { open(origin + "/forgot-password") }
          }
        txt("Show password", 13, true, 1f).apply {
          gravity = Gravity.END or Gravity.CENTER_VERTICAL
          minHeight = dp(36)
          setTextColor(wine)
          setOnClickListener {
            val hidden =
              pass.transformationMethod is android.text.method.PasswordTransformationMethod
            pass.transformationMethod =
              if (hidden) null else android.text.method.PasswordTransformationMethod.getInstance()
            pass.setSelection(pass.length())
            text = if (hidden) "Hide password" else "Show password"
          }
        }
      }
      val policies = check("I accept the Terms & Conditions and Risk Disclosure.")
      val age = check("I am 18 or older and consent to the Privacy Policy.")
      val warning = txt("").apply { visibility = View.GONE }
      var waiting = false
      fun ready(): Boolean {
        if (waiting) return false
        if (!policies.isChecked || !age.isChecked) {
          warning.text = "Please confirm both statements."
          warning.visibility = View.VISIBLE
          return false
        }
        warning.visibility = View.GONE
        return true
      }
      fun failure(s: String) {
        waiting = false
        warning.text = s
        warning.visibility = View.VISIBLE
      }
      btn(if (signup) "Create account" else "Sign in", true) {
        if (!ready()) return@btn
        val e = email.text.toString().trim()
        val p = pass.text.toString()
        if (!android.util.Patterns.EMAIL_ADDRESS.matcher(e).matches() || p.isBlank()) {
          failure("Enter your email and password.")
          return@btn
        }
        waiting = true
        warning.visibility = View.VISIBLE
        if (name != null) {
          val full = name.text.toString().trim()
          if (full.length !in 2..80 || p.length < 8) {
            failure("Enter your full name and at least 8 password characters.")
            return@btn
          }
          warning.text = "Creating account…"
          task({ api.register(e, p, full) }, ::failure) {
            signup = false
            render()
            AlertDialog.Builder(this@MainActivity)
              .setTitle("Check your email")
              .setMessage(
                "If confirmation is required, follow the link in your email, then sign in here."
              )
              .setPositiveButton("OK", null)
              .show()
          }
          return@btn
        }
        warning.text = "Signing in…"
        task({ api.login(null, e, p) }, ::failure) {
          pass.text.clear()
          signed = true
          render()
        }
      }
      btn("Continue with Google") {
        if (ready()) {
          waiting = true
          task({ api.authorize() }, ::failure) {
            waiting = false
            open(it)
          }
        }
      }
    }
  }

  private var screenScroll: ScrollView? = null
  private var lastRefresh = 0L

  private fun refresh() {
    val t = SystemClock.elapsedRealtime()
    if (busy || !signed || t - lastRefresh < 800) return
    lastRefresh = t
    val old = screenScroll?.scrollY ?: 0
    render()
    val v = rev
    screenScroll?.post { if (v == rev) screenScroll?.scrollTo(0, old) }
  }

  private fun notices() {
    if (
      Build.VERSION.SDK_INT >= 33 &&
        checkSelfPermission("android.permission.POST_NOTIFICATIONS") != 0
    )
      requestPermissions(arrayOf("android.permission.POST_NOTIFICATIONS"), 1)
    else
      startActivity(
        Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
          .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, packageName)
      )
  }

  private fun offerSession() {
    if (
      !signed ||
        !foreground ||
        !getSystemService(NotificationManager::class.java).areNotificationsEnabled()
    )
      return
    scheduleInbox(this)
    if (!AlertSession.active && getSharedPreferences("ui", 0).getBoolean("background", true))
      runCatching { startForegroundService(Intent(this, AlertSession::class.java)) }
  }

  private fun askAlerts() {
    if (
      Build.VERSION.SDK_INT < 33 ||
        checkSelfPermission("android.permission.POST_NOTIFICATIONS") == 0
    )
      return offerSession()
    val pref = getSharedPreferences("ui", 0)
    if (pref.getBoolean("asked", false)) return
    pref.edit().putBoolean("asked", true).apply()
    AlertDialog.Builder(this)
      .setTitle("Trading alerts")
      .setMessage(
        "Get updates about orders, risk limits and trade ideas and enable optional background alerts."
      )
      .setNegativeButton("Later", null)
      .setPositiveButton("Continue") { _, _ -> notices() }
      .show()
  }

  private var renderedPage = ""

  private fun render() {
    fxCall?.cancel()
    fxCall = null
    fxResume = false
    rev++
    updates.clear()
    chart = null
    extra = emptySet()
    val root =
      box().apply {
        clipChildren = true
        clipToPadding = true
        finishAs(Finish.DESK)
        setOnApplyWindowInsetsListener { v, i ->
          v.setPadding(
            i.systemWindowInsetLeft,
            i.systemWindowInsetTop,
            i.systemWindowInsetRight,
            i.systemWindowInsetBottom,
          )
          i
        }
      }

    if (signed && foreground) events.start() else events.stop()
    if (signed && page == "Zerion AI") {
      screenScroll = null
      list = root
      notice = list.txt("").apply { visibility = View.GONE }
      setContentView(root)
      ai()
      scheduleInbox(this)
      startPolling(rev)
      return
    }
    val scroll =
      PullRefresh(this) { if (signed && !expanded) refresh() }
        .apply {
          screenScroll = this
          clipChildren = true
          clipToPadding = true
        }
    list =
      box().apply {
        gravity = Gravity.TOP
        setPadding(dp(14), dp(12), dp(14), dp(26))
      }
    if (signed && !expanded) root.addView(header()) else if (!signed) root.setBackgroundColor(ivory)
    scroll.addView(list)
    root.addView(scroll, LinearLayout.LayoutParams(-1, 0, 1f))
    notice = list.txt("", 14, true).apply { visibility = View.GONE }
    if (signed && !expanded)
      root.addView(
        box(true).apply {
          finishAs(Finish.BAR)
          setPadding(dp(7), dp(6), dp(7), dp(6))
          for (p in tabs) tile(p, title(p), p == page, true)
        }
      )
    setContentView(root)
    if (android.animation.ValueAnimator.areAnimatorsEnabled() && page != renderedPage) {
      list.alpha = .45f
      list.translationY = dp(6).toFloat()
      list.animate().alpha(1f).translationY(0f).setDuration(155).start()
    }
    renderedPage = page
    if (!signed) {
      authenticate()
      return
    }
    askAlerts()
    subscribe()
    if (page != "Home" && !expanded)
      list.row {
        icon("Back") { back() }
        txt(title(page), 21, true, 1f)
        if (page == "Chart") icon("Watchlist") { go("Watchlist") }
        else icon("Refresh") { refresh() }
      }
    when (page) {
      "Home" -> home()
      "Markets" -> {
        list.btn("OANDA  ·  Forex & metals") { go("OANDA") }
        marketRows(watch)
        list.btn("Open watchlist") { go("Watchlist") }
      }
      "Options" -> options()
      "Account" -> account()
      "Journal" -> journal()
      "Watchlist" -> watchlists()
      "Drafts" -> drafts()
      "Strategies" -> strategies()
      "Backtests" -> backtests()
      "Chart" -> {
        terminal()
        if (!expanded) {
          if (lastAction.isNotBlank() && lastScope == mode + "|" + selected.id)
            list.txt(lastAction, 15, true)
        }
        positions(false)
      }
      "P&L" -> sections()
      "Ideas" -> ideas()
      "Alerts" -> alerts()
      "Risk" -> risk()

      "Brokers" -> brokers()
      "OANDA" -> forex()
      "History" -> history()
    }
    val v = rev
    fun clock() {
      if (v != rev) return
      updates.toList().forEach { it() }
      if (foreground) chart?.postInvalidateOnAnimation()
      ui.postDelayed({ clock() }, 1000)
    }
    clock()
    scheduleInbox(this)
    startPolling(v)
  }

  private fun startPolling(v: Int) {
    fun inbox() {
      if (v != rev) return
      pollAlerts(v)
      ui.postDelayed({ inbox() }, if (events.joined) 60000 else 15000)
    }
    ui.postDelayed({ inbox() }, 2000)
  }

  private fun watchValue(fn: () -> Unit) {
    updates.add(fn)
    fn()
  }

  private fun LinearLayout.price(m: Market) {
    val value = txt("—", 16, true).apply { gravity = Gravity.END }
    watchValue {
      val q = feed.ticks[m.id]
      val s = if (q == null) "—" else fmt(q.price) + if (q.fresh()) "" else "\nLast quote"
      if (value.text != s) value.text = s
    }
  }

  private fun terminal() {
    if (expanded) {
      plotCard(false)
      return
    }
    list.chips {
      watch.forEach {
        btn(it.symbol, it == selected) {
          selected = it
          render()
        }
      }
    }
    val search = box().apply { visibility = View.GONE }
    list.row {
      val term = field("Symbol or contract", w = 1f)
      var serial = 0
      val generation = rev
      fun find() {
        val text = term.text.toString().trim()
        val id = ++serial
        if (text.isBlank()) {
          search.visibility = View.GONE
          return
        }
        task({ api.call("/markets/search?q=" + Uri.encode(text)).rows() }) { rows ->
          if (serial != id || rev != generation) return@task
          search.visibility = View.VISIBLE
          search.removeAllViews()
          if (rows.isEmpty()) search.txt("No matching instrument")
          rows.take(10).forEach { r ->
            search.btn(r.str("symbol") + " · " + r.str("market")) {
              if (r.str("market") in listOf("indian-futures", "indian-options"))
                r.optInt("lotSize").takeIf { it > 0 }?.let { lots[r.str("id")] = it }
              selected = Market(r.str("id"), r.str("symbol"), r.str("market"))
              render()
            }
          }
        }
      }
      term.observe { termText ->
        val tag = ++serial
        if (termText.trim().length < 2) search.visibility = View.GONE
        else ui.postDelayed({ if (tag == serial && rev == generation) find() }, 360)
      }
      btn("Search", true) { find() }
    }
    list.place(search)
    val m = selected
    plotCard(false)
    if (m.kind == "unknown") {
      list.txt("Search for this contract to verify its units before trading.")
      return
    }
    if (mode == "live" && m.id.startsWith("coindcx:")) {
      card {
        txt("Spot protection unavailable", 17, true)
        txt("Search for a supported futures contract to review separately.")
      }
      return
    }
    if (mode == "live" && m.kind == "indian-index") {
      card {
        txt("Choose a tradable contract", 17, true)
        txt("An index is a reference price. Select a future or option.")
        btn("Option chain", true) {
          underlying = m.symbol
          expiry = ""
          go("Options")
        }
      }
      return
    }
    card {
      txt(label + " market order", 17, true)
      val derivative = m.kind in listOf("indian-options", "indian-futures")
      val index = m.kind == "indian-index"
      val forexlive = m.kind == "forex" && mode == "live"
      val unitLabel =
        when {
          derivative -> "Lots"
          index -> "Index units"
          forexlive -> "MT5 lots"
          m.kind == "indian-equity" -> "Shares"
          else -> "Units"
        }
      val size =
        txt(
          when {
            derivative -> "Lot size · " + (lots[m.id]?.toString() ?: "Unavailable")
            index -> "Paper index · select a contract for exchange lots"
            else -> m.symbol + " · " + currency(m)
          },
          13,
        )
      val key = mode + "|" + m.id
      val draft = tickets.getOrPut(key) { arrayOf("", "", "") }
      val qty = field(unitLabel, true).apply { setText(draft[0]) }
      if (index) {
        var usingLots = lots.containsKey(m.id)
        if (usingLots) qty.hint = "Lots"
        btn("Select option contract") {
          underlying = m.symbol
          expiry = ""
          go("Options")
        }
        if (m in watch.take(2))
          task(
            {
              (api.call("/markets/options?underlying=" + Uri.encode(m.symbol)) as J)
                .opt("contracts")
                .rows()
                .map { it.optInt("lotSize") }
                .distinct()
                .singleOrNull()
            },
            {},
          ) { n ->
            if (n != null && n > 0) {
              if (usingLots && lots[m.id] != n) {
                lots.remove(m.id)
                usingLots = false
                qty.text.clear()
                qty.hint = "Index units"
              }
              val toggle =
                btn(if (usingLots) "Use index units" else "Use lots of $n (paper index)") {}
              toggle.setOnClickListener {
                usingLots = !usingLots
                if (usingLots) lots[m.id] = n else lots.remove(m.id)
                qty.text.clear()
                qty.hint = if (usingLots) "Lots" else "Index units"
                toggle.text = if (usingLots) "Use index units" else "Use lots of $n (paper index)"
              }
            }
          }
      }
      val stop =
        field(if (mode == "live") "Stop loss" else "Stop loss (optional)", true).apply {
          setText(draft[1])
        }
      val target =
        field(if (mode == "live") "Target" else "Target (optional)", true).apply {
          setText(draft[2])
        }
      val estimate = txt("", 14, true)
      fun estimate() {
        val price = feed.ticks[m.id]?.takeIf { it.fresh() }?.price
        val units = (qty.text.toString().toDoubleOrNull() ?: 0.0) * (lots[m.id] ?: 1)
        val sl = stop.text.toString().toDoubleOrNull()
        val tp = target.text.toString().toDoubleOrNull()
        val line =
          when {
            price == null -> "Waiting for a current price"
            derivative && lots[m.id] == null -> "Choose a contract with a verified lot size"
            units <= 0 || !units.isFinite() -> "Market  " + fmt(price) + " " + currency(m)
            forexlive -> "Broker margin and contract value apply"
            else ->
              buildString {
                append(fmt(units) + " units × " + fmt(price) + " " + currency(m))
                append("\nNotional  " + fmt(price * units) + " " + currency(m))
                if (sl != null) append("\nAt stop  −" + fmt(abs(price - sl) * units))
                if (tp != null) append("    At target  +" + fmt(abs(price - tp) * units))
                if (sl != null && tp != null && abs(price - sl) > 0) {
                  if ((price - sl) * (tp - price) > 0)
                    append("\nRisk / reward   1 : " + fmt(abs((tp - price) / (price - sl))))
                  else append("\nCheck stop and target direction")
                }
                append("\nBefore fees and slippage")
              }
          }
        if (estimate.text != line) estimate.text = line
      }
      listOf(qty, stop, target).forEachIndexed { i, input ->
        input.observe {
          draft[i] = it
          estimate()
        }
      }
      watchValue { estimate() }
      row {
        for (side in listOf("buy", "sell")) btn(
          side.replaceFirstChar { it.uppercase() },
          side == "buy",
          1f,
        ) {
          val q = feed.ticks[m.id]
          if (q == null || !q.fresh()) {
            message("Waiting for a fresh provider price.")
            return@btn
          }
          val order =
            obj(
              "instrumentId" to m.id,
              "market" to m.kind,
              "symbol" to m.symbol,
              "side" to side,
              "entry" to q.price,
            )
          for ((name, field) in
            listOf("quantity" to qty, "stopLoss" to stop, "takeProfit" to target)) {
            if (field.text.isBlank() && name != "quantity") continue
            val n = field.text.toString().toDoubleOrNull()
            if (n == null || !n.isFinite() || n <= 0) {
              message("Check " + field.hint)
              return@btn
            }
            order.put(name, n)
          }
          if (m.kind == "indian-equity" && order.optDouble("quantity") % 1 != 0.0) {
            message("Enter whole shares")
            return@btn
          }
          val lot = lots[m.id]
          if (derivative && lot == null) {
            message("Select a verified contract")
            return@btn
          }
          if (lot != null && order.optDouble("quantity") % 1.0 != 0.0) {
            message("Enter a whole number of lots")
            return@btn
          }
          if (lot != null) order.put("quantity", order.optDouble("quantity") * lot)
          if (mode == "live" && (!order.has("stopLoss") || !order.has("takeProfit"))) {
            message("Enter stop loss and target for a real order.")
            return@btn
          }
          review("/chart/trade", order)
        }
      }
      row {
        btn("Positions", w = 1f) { go("P&L") }
        btn("Risk limits", w = 1f) { go("Risk") }
      }
    }
  }

  private fun confirm(title: String, summary: String, action: () -> Unit) {
    val v = rev
    AlertDialog.Builder(this, android.R.style.Theme_Material_Light_Dialog_Alert)
      .setTitle(title)
      .setMessage(summary)
      .setNegativeButton("Cancel", null)
      .setPositiveButton("Confirm") { _, _ -> if (v == rev && !busy) action() }
      .show()
  }

  private fun review(path: String, b: J) {
    b.put("confirmed", true)
      .put("mode", mode)
      .put("reviewedAt", System.currentTimeMillis())
      .put("clientOrderId", UUID.randomUUID().toString())
    val details =
      b.str("side").uppercase() +
        "  " +
        b.str("symbol") +
        " × " +
        b.str("quantity") +
        "\nReference " +
        b.str("entry") +
        "\nSL " +
        b.optString("stopLoss", "—") +
        "   Target " +
        b.optString("takeProfit", "—")
    confirm(
      "Approve " + label + " order",
      details +
        if (path.endsWith("/approve") && mode == "paper")
          "\nWait for the original entry. Expires 10 minutes after suggestion. Automatic trailing at 1R and 2R."
        else if (mode == "live") "\nReal money. Check protection at the broker." else "",
    ) {
      submit(path, b)
    }
  }

  private fun submit(path: String, b: J) {
    if (busy) return
    busy = true
    val v = rev
    Thread {
        val result = runCatching { api.call(path, b) as J }
        ui.post {
          busy = false
          if (v == rev)
            result.fold(
              {
                lastScope = if (page == "Chart") mode + "|" + selected.id else ""
                tickets.remove(lastScope)
                lastAction =
                  label +
                    " · " +
                    it.optString("message", "Request submitted. Check positions.") +
                    " " +
                    it.str("proposalId").take(8)
                if (it.has("watch")) {
                  ledgerTab = "Pending"
                  go("History")
                } else if (page == "Chart") render()
                else {
                  section = "Active"
                  go("P&L")
                }
                message(lastAction)
              },
              { e ->
                if (
                  e is Failure &&
                    e.code == "RISK_CONFIRMATION_REQUIRED" &&
                    path == "/chart/trade" &&
                    b.str("mode") == "paper" &&
                    !b.optBoolean("riskOverrideConfirmed")
                ) {
                  // The rejected paper proposal already reserved its ID. Only an explicit second
                  // approval can create another.
                  confirm("Paper risk limit", e.reason) {
                    submit(
                      path,
                      b.put("riskOverrideConfirmed", true)
                        .put("clientOrderId", UUID.randomUUID().toString())
                        .put("reviewedAt", System.currentTimeMillis()),
                    )
                  }
                } else
                  message(
                    (e as? Failure)?.reason ?: "Status unknown. Check orders before retrying."
                  )
              },
            )
        }
      }
      .start()
  }

  private val drawings = mutableMapOf<String, Candles.State>()

  private fun chartTools(plot: Candles) {
    val actions =
      arrayOf(
        "Zoom +",
        "Zoom −",
        "Earlier",
        "Later",
        "Latest",
        "Trend line",
        "Price line",
        "Fibonacci",
        "Undo",
        "Clear",
        "Strategies",
        "Analyze chart",
        if (resources.configuration.orientation == 2) "Portrait" else "Landscape",
      )
    AlertDialog.Builder(this)
      .setTitle("Chart tools")
      .setItems(actions) { _, i ->
        when (val name = actions[i]) {
          "Strategies" -> go("Strategies")
          "Analyze chart" -> {
            if (plot.width == 0 || plot.height == 0) return@setItems
            resetChat()
            val bitmap = Bitmap.createBitmap(plot.width, plot.height, Bitmap.Config.ARGB_8888)
            plot.draw(Canvas(bitmap))
            val out = java.io.ByteArrayOutputStream()
            bitmap.compress(Bitmap.CompressFormat.JPEG, 90, out)
            bitmap.recycle()
            image =
              android.util.Base64.encodeToString(out.toByteArray(), android.util.Base64.NO_WRAP)
            prompt =
              "Analyze " +
                selected.symbol +
                " " +
                interval() +
                " in " +
                currency(selected) +
                ". Direction, trigger, entry, SL and target?"
            go("Zerion AI")
          }
          "Portrait",
          "Landscape" -> {
            expanded = true
            requestedOrientation = if (name == "Portrait") 1 else 6
            render()
          }
          else -> plot.action(name)
        }
      }
      .show()
  }

  override fun onConfigurationChanged(config: android.content.res.Configuration) {
    super.onConfigurationChanged(config)
    if (signed && page == "Chart") render()
  }

  private fun plotCard(preview: Boolean) {
    val m = selected
    card {
      row {
        txt(m.symbol + " · " + currency(m), 16, true, 1f)
        price(m)
        icon(if (expanded) "Close" else "Full") {
          if (preview) {
            go("Chart")
          } else {
            expanded = !expanded
            if (!expanded) requestedOrientation = -1
            render()
          }
        }
      }
      val wide =
        expanded &&
          resources.configuration.orientation ==
            android.content.res.Configuration.ORIENTATION_LANDSCAPE
      if (!wide)
        row {
          for (i in listOf(1, 3, 5, 15, 30, 60, 1440)) btn(
              when (i) {
                60 -> "1h"
                1440 -> "1d"
                else -> i.toString() + "m"
              },
              i == tf,
              1f,
            ) {
              if (tf != i) {
                tf = i
                render()
              }
            }
            .apply {
              setPadding(0, 0, 0, 0)
              maxLines = 1
              setAutoSizeTextTypeUniformWithConfiguration(
                9,
                13,
                1,
                android.util.TypedValue.COMPLEX_UNIT_SP,
              )
            }
        }
      clipChildren = true
      val plot =
        Candles(this@MainActivity, tf, drawings.getOrPut(m.id + "|" + tf) { Candles.State() })
      if (!preview)
        row {
          if (wide)
            btn(interval(), w = 1f) {
              val values = listOf(1, 3, 5, 15, 30, 60, 1440)
              AlertDialog.Builder(this@MainActivity)
                .setTitle("Time frame")
                .setItems(arrayOf("1m", "3m", "5m", "15m", "30m", "1h", "1d")) { _, i ->
                  tf = values[i]
                  render()
                }
                .show()
            }
          btn("−", w = 1f) { plot.action("Zoom −") }
          btn("+", w = 1f) { plot.action("Zoom +") }
          btn("Latest", w = 1.6f) { plot.action("Latest") }
          btn("Tools", true, 1.6f) { chartTools(plot) }
        }
      chart = plot
      feed.ticks[m.id]?.takeIf { it.fresh() }?.let { plot.tick(it) }
      val height =
        if (preview) 210
        else if (expanded) max(146, resources.configuration.screenHeightDp - if (wide) 190 else 240)
        else (resources.configuration.screenHeightDp - 432).coerceIn(230, 345)
      addView(plot, LinearLayout.LayoutParams(-1, dp(height)).apply { topMargin = dp(12) })
      val interval =
        when (tf) {
          60 -> "1h"
          1440 -> "1d"
          else -> tf.toString() + "m"
        }
      task(
        { api.call("/studies?instrument=" + Uri.encode(m.id) + "&tf=" + interval) as J },
        {
          plot.unavailable()
          txt(it)
        },
      ) { rows ->
        val candles = rows.opt("candles").rows()
        if (candles.isEmpty()) plot.unavailable()
        else {
          plot.history(candles)
          feed.ticks[m.id]?.takeIf { it.fresh() }?.let { plot.tick(it) }
          plot.studies(rows)
        }
        val plots = rows.opt("plots").rows()
        if (plots.isNotEmpty()) {
          txt(plots.joinToString("  ·  ") { it.str("name") } + "  ·  Closed signals", 12)
          val v = rev
          val period = tf * 60000L
          val anchor =
            runCatching { java.time.Instant.parse(candles.last().str("time")).toEpochMilli() }
              .getOrDefault(0)
          fun repeatAtClose() {
            val delay = period - Math.floorMod(System.currentTimeMillis() - anchor, period) + 1800
            ui.postDelayed(
              {
                if (v == rev && !isDestroyed) {
                  if (hasWindowFocus())
                    task(
                      {
                        api.call("/studies?instrument=" + Uri.encode(m.id) + "&tf=" + interval) as J
                      },
                      { repeatAtClose() },
                    ) { next ->
                      if (
                        next.optBoolean("studiesReady") && next.opt("candles").rows().isNotEmpty()
                      )
                        plot.studies(next)
                      repeatAtClose()
                    }
                  else repeatAtClose()
                }
              },
              delay,
            )
          }
          repeatAtClose()
        }
        if (!rows.optBoolean("studiesReady", true)) txt("Rules unavailable. Pull to refresh.")
      }
      if (preview) btn("Open chart & order", true) { go("Chart") }
    }
  }

  private val tickets = mutableMapOf<String, Array<String>>()
  private var section = "Active"
  private var lastAction = ""
  private var lastScope = ""

  private fun EditText.observe(change: (String) -> Unit) {
    addTextChangedListener(
      object : android.text.TextWatcher {
        override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}

        override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
          change(s?.toString().orEmpty())
        }

        override fun afterTextChanged(s: android.text.Editable?) {}
      }
    )
  }

  private fun sections() {
    list.chips {
      for (p in listOf("Active", "P&L", "Holdings", "Orders")) btn(p, section == p) {
        section = p
        render()
      }
    }
    if (section == "Orders") history() else positions(false)
  }

  private fun paperBook() {
    val byChart = page == "Chart"
    val tab = if (byChart) "Active" else section
    val info = card {
      txt(if (byChart) "Paper positions · " + selected.symbol else "Paper · " + tab, 17, true)
    }
    if (expanded) info.visibility = View.GONE
    val summary = info.txt("Loading positions…")
    task({ api.call("/paper/positions").rows() }, { summary.text = it }) { all ->
      val rows =
        all.filter { r ->
          r.optDouble("quantity", 0.0) != 0.0 &&
            (!byChart || r.str("instrumentId").equals(selected.id, true)) &&
            (tab != "Holdings" || r.str("market") == "indian-equity" && r.optDouble("quantity") > 0)
        }
      extra = rows.map { it.str("instrumentId") }.filter { it.isNotBlank() }.toSet()
      subscribe()
      fun rate(r: J) = r.optDouble("paperRate", 1.0)
      fun mark(r: J) =
        feed.ticks[r.str("instrumentId")]?.takeIf { it.fresh() }?.price?.times(rate(r))
          ?: r.optDouble("markPrice")
      fun pnl(r: J) = (mark(r) - r.optDouble("averagePrice")) * r.optDouble("quantity")
      watchValue {
        val stale = rows.any { feed.ticks[it.str("instrumentId")]?.fresh() != true }
        summary.text =
          if (rows.isEmpty())
            if (tab == "Holdings") "No simulated long equity holdings" else "No open positions"
          else
            "${rows.size} open   ·   P&L ₹" +
              fmt(rows.sumOf { pnl(it) }) +
              if (stale) "   ·   Last marks" else ""
      }
      if (tab == "P&L")
        task({ api.call("/paper/account") as J }) { a ->
          info.txt(
            "Realized today  ₹" +
              fmt(a.optDouble("dailyPnl")) +
              "\nRealized total  ₹" +
              fmt(a.optDouble("totalPnl")),
            16,
            true,
          )
        }
      for (r in rows) card {
        val entry = r.optDouble("averagePrice") / rate(r)
        if (expanded) visibility = View.GONE
        fun exitPaper() {
          confirm(
            "Close paper · " + r.str("symbol"),
            r.str("quantity") +
              " " +
              (if (r.optDouble("quantity") == 1.0) "unit" else "units") +
              " at market\nEstimated P&L ₹" +
              fmt(pnl(r)) +
              " before costs",
          ) {
            submit("/paper/positions/close", obj("positionId" to r.str("id")))
          }
        }
        if (byChart)
          chart?.position(
            entry,
            {
              (if (feed.ticks[r.str("instrumentId")]?.fresh() == true) "P&L ₹" else "Last P&L ₹") +
                fmt(pnl(r))
            },
            ::exitPaper,
          )
        val m = Market(r.str("instrumentId"), r.str("symbol"), r.str("market"))
        txt(m.symbol + "  ×  " + r.str("quantity"), 17, true)
        val result = txt("", 21, true)
        val quote = txt("")
        watchValue {
          result.text = "₹" + fmt(pnl(r))
          quote.text =
            "Entry " + fmt(entry) + "   Mark " + fmt(mark(r) / rate(r)) + " " + currency(m)
        }
        txt(
          "SL " +
            fmt(r.optDouble("stopLoss") / rate(r)) +
            "   Target " +
            fmt(r.optDouble("targetPrice") / rate(r))
        )
        row {
          if (!byChart)
            btn("Chart", w = 1f) {
              selected = m
              go("Chart")
            }
          btn("Exit paper", true, action = ::exitPaper)
        }
      }
    }
  }

  private fun portfolio(compact: Boolean) {
    val kpi = card {
      row {
        txt("Paper equity", 16, true, 1f)
        icon(if (masked) "Show" else "Hide") {
          masked = !masked
          render()
        }
      }
    }
    val equity = kpi.txt("—", 29, true)
    kpi.divider()
    val stats = mutableListOf<TextView>()
    for (pair in listOf(listOf("Open P&L", "Realized P&L"), listOf("Cash", "Buying power"))) kpi
      .row {
        for (caption in pair) {
          place(
            box().apply {
              txt(caption, 13).setTextColor(wine)
              stats.add(
                txt("—", 16, true).apply {
                  maxLines = 1
                  setAutoSizeTextTypeUniformWithConfiguration(
                    10,
                    16,
                    1,
                    android.util.TypedValue.COMPLEX_UNIT_SP,
                  )
                }
              )
            },
            1f,
          )
        }
      }
    kpi.divider()
    val status = kpi.txt("Syncing positions…", 13)
    if (compact)
      kpi.row {
        btn("New order", true, 1f) { go("Chart") }
        btn("Positions", w = 1f) { go("P&L") }
      }
    task(
      { api.call("/paper/positions").rows().filter { it.optDouble("quantity", 0.0) != 0.0 } },
      { status.text = it },
    ) { rows ->
      extra = rows.map { it.str("instrumentId") }.filter { it.isNotEmpty() }.toSet()
      subscribe()
      fun mark(r: J) =
        feed.ticks[r.str("instrumentId")]
          ?.takeIf { it.fresh() }
          ?.price
          ?.times(r.optDouble("paperRate", 1.0)) ?: r.optDouble("markPrice")
      fun profit(r: J) = (mark(r) - r.optDouble("averagePrice")) * r.optDouble("quantity")
      watchValue {
        val held = rows.any { feed.ticks[it.str("instrumentId")]?.fresh() != true }
        val state =
          when (rows.size) {
            0 -> "No open positions"
            1 -> "1 open position"
            else -> "${rows.size} open positions"
          } + if (held) "  ·  Last available marks" else ""
        if (status.text != state) status.text = state
      }
      task({ api.call("/paper/account") as J }) { a ->
        fun money(n: Double) =
          if (masked) "••••"
          else if (!n.isFinite()) "—"
          else (if (a.str("currency") == "INR") "₹" else a.str("currency") + " ") + fmt(n)
        stats[1].text = money(a.optDouble("totalPnl"))
        stats[2].text = money(a.optDouble("cashBalance"))
        stats[3].text = money(a.optDouble("buyingPower"))
        watchValue {
          val adj = rows.sumOf { (mark(it) - it.optDouble("markPrice")) * it.optDouble("quantity") }
          val amount = money(a.optDouble("equity") + adj)
          if (equity.text != amount) equity.text = amount
          val profitText = money(rows.sumOf { profit(it) })
          if (stats[0].text != profitText) stats[0].text = profitText
        }
      }
    }
  }

  private fun positions(compact: Boolean) {
    if (compact && page == "Home")
      list.row {
        txt("Overview", 23, true, 1f)
        icon("Refresh") { refresh() }
        icon("Account") { go("Account") }
      }
    if (mode == "paper") {
      if (compact) portfolio(true) else paperBook()
    } else
      for (broker in listOf("upstox", "coindcx", "exness-mt5")) {
        val inChart = page == "Chart"
        if (
          inChart &&
            broker !=
              when {
                selected.id.startsWith("upstox:") -> "upstox"
                selected.kind == "forex" -> "exness-mt5"
                else -> "coindcx"
              }
        )
          continue
        val status = card {
          row {
            txt(broker.uppercase(), 16, true, 1f)
            btn("Manage") { go("Brokers") }
          }
        }
        if (expanded) status.visibility = View.GONE
        task(
          {
            api.call("/live/account?broker=" + broker + if (inChart) "&view=positions" else "") as J
          },
          {
            if (expanded) {
              notice.text = it
              notice.visibility = View.VISIBLE
            }
            status.txt(it)
            if (it.contains("Reconnect Upstox")) upstoxExpired = true
            status.btn(
              if (it.contains("Connect") || it.contains("Reconnect")) "Connect account" else "Retry"
            ) {
              if (it.contains("Connect") || it.contains("Reconnect")) go("Brokers") else refresh()
            }
          },
        ) { data ->
          if (broker == "upstox") upstoxExpired = false
          val mt = broker == "exness-mt5"
          val coin = broker == "coindcx"
          if (mt && data.str("environment") != "real") {
            status.txt("Real MT5 account required")
            return@task
          }
          val rows = data.opt(if (coin) "futuresPositions" else "positions").rows()
          if (!compact && !inChart && section == "Holdings") {
            val held =
              when {
                coin -> data.opt("balances").rows().filter { it.optDouble("balance", 0.0) > 0 }
                mt -> emptyList()
                else -> data.opt("holdings").rows()
              }
            if (held.isEmpty()) status.txt("No holdings")
            held.forEach { r ->
              status.txt(
                if (coin) r.str("currency") + "   " + r.str("balance")
                else
                  r.str("tradingsymbol") +
                    " × " +
                    r.str("quantity") +
                    "    P&L ₹" +
                    fmt(r.optDouble("pnl"))
              )
            }
            return@task
          }
          if (compact && broker == "upstox") {
            val prof = data.optJSONObject("profile")?.optJSONObject("data")
            val display = prof?.str("user_name").orEmpty()
            if (display.isNotBlank()) status.txt(display, 15, true)
          }
          if (compact && mt)
            data.optJSONObject("account")?.let { a ->
              status.txt(
                "Equity  " + fmt(a.optDouble("equity")) + " " + a.str("currency"),
                18,
                true,
              )
            }
          if (compact)
            data.optJSONObject("funds")?.optJSONObject("data")?.optJSONObject("equity")?.let { funds
              ->
              status.txt("Available  ₹" + fmt(funds.optDouble("available_margin")), 18, true)
            }
          var count = 0
          for (r in rows) {
            val qty = r.optDouble(if (mt) "volume" else if (coin) "active_pos" else "quantity", 0.0)
            if (qty == 0.0 || !qty.isFinite()) continue
            val name =
              listOf("trading_symbol", "tradingsymbol", "pair", "symbol")
                .map { r.str(it) }
                .firstOrNull { it.isNotEmpty() } ?: continue
            val key = r.str("instrument_token")
            val wire =
              if (mt) "forex:" + name else if (coin) "coindcx-futures:" + name else "upstox:" + key
            if (inChart && !wire.equals(selected.id, true)) continue
            count++
            extra = extra + wire
            val entry =
              r.optDouble(if (mt) "price_open" else if (coin) "avg_price" else "average_price")
            val result = r.optDouble(if (mt) "profit" else if (coin) "unrealized_pnl" else "pnl")

            val exit = obj("broker" to broker)
            if (mt) exit.put("ticket", r.optLong("ticket")).put("volume", abs(qty))
            else if (coin) exit.put("positionId", r.str("id"))
            else
              exit.put("instrumentToken", key).put("quantity", qty).put("product", r.str("product"))
            fun profit(): String {
              val tick = feed.ticks[wire]?.takeIf { it.fresh() }
              val ccy =
                when {
                  mt -> data.optJSONObject("account")?.str("currency").orEmpty()
                  coin -> r.str("margin_currency_short_name").ifBlank { "USDT" }
                  else -> "INR"
                }
              return if (tick != null && !mt && !coin)
                "Est. P&L " + fmt((tick.price - entry) * qty) + " " + ccy
              else "Broker P&L " + fmt(result) + " " + ccy
            }
            fun closeLive() {
              confirm(
                "Real exit · " + broker,
                name +
                  " × " +
                  qty +
                  " · " +
                  r.str("product") +
                  "\n" +
                  profit() +
                  "\nExit with real money?",
              ) {
                submit("/live/positions/exit", exit)
              }
            }
            if (inChart) chart?.position(entry, ::profit, ::closeLive)
            if (!compact && !expanded)
              card {
                txt(name + " × " + qty, 17, true)
                txt("Entry " + fmt(entry))
                val value = txt("", 19, true)
                watchValue {
                  val next = profit()
                  if (value.text != next) value.text = next
                }
                btn("Exit real position", true, action = ::closeLive)
              }
          }
          subscribe()
          status.txt(count.toString() + " open positions")
          if (!compact && !inChart && section == "P&L") {
            val profits =
              rows.map { it.optDouble(if (mt) "profit" else if (coin) "unrealized_pnl" else "pnl") }
            status.txt(
              "Broker P&L  " +
                fmt(profits.sum()) +
                " " +
                when {
                  mt -> data.optJSONObject("account")?.str("currency").orEmpty()
                  coin -> "USDT"
                  else -> "INR"
                },
              18,
              true,
            )
          }
          if (compact) status.btn("View positions") { go("P&L") }
          if (compact && coin)
            data
              .opt("balances")
              .rows()
              .filter { it.optDouble("balance", 0.0) > 0 }
              .forEach { status.txt(it.str("currency") + "  " + it.str("balance")) }
        }
      }
    if (!compact && page != "Chart")
      list.row {
        btn("New order", true, 1f) { go("Chart") }
        btn("Order history", w = 1f) { go("History") }
      }
  }

  private fun stamp(value: String) =
    runCatching {
        java.time.Instant.parse(value)
          .atZone(java.time.ZoneId.of("Asia/Kolkata"))
          .format(
            java.time.format.DateTimeFormatter.ofPattern(
              "dd MMM · HH:mm:ss 'IST'",
              java.util.Locale.ENGLISH,
            )
          )
      }
      .getOrDefault("—")

  private var ledgerTab = "Trades"

  private fun history() {
    list.chips {
      listOf("Trades", "Orders", "Pending").forEach { t ->
        btn(t, ledgerTab == t) {
          ledgerTab = t
          render()
        }
      }
    }
    if (mode == "live" && ledgerTab != "Pending") {
      list.txt("Upstox  ·  Today  ·  IST", 14, true)
      task({ api.call("/live/account?broker=upstox&view=ledger") as J }) { data ->
        if (ledgerTab == "Trades") {
          val positions = data.opt("positions").rows()
          for (r in positions) card {
            txt(
              r.str("trading_symbol").ifEmpty { r.str("tradingsymbol") } +
                " · " +
                r.str("exchange"),
              16,
              true,
            )
            txt(
              "Bought " +
                r.str("buy_quantity") +
                " × ₹" +
                fmt(r.optDouble("buy_price")) +
                "  ·  Sold " +
                r.str("sell_quantity") +
                " × ₹" +
                fmt(r.optDouble("sell_price"))
            )
            txt(
              "Realized ₹" +
                fmt(r.optDouble("realised")) +
                "  ·  Open ₹" +
                fmt(r.optDouble("unrealised")),
              15,
              true,
            )
          }
        }
        val rows = data.opt(if (ledgerTab == "Trades") "trades" else "orders").rows()
        if (rows.isEmpty()) list.txt("No broker records for today.")
        for (r in
          rows
            .sortedByDescending {
              it.str("exchange_timestamp").ifEmpty { it.str("order_timestamp") }
            }
            .take(100)) card {
          val id = "upstox:" + r.str("instrument_token")
          val qty = r.optInt("quantity")
          val lot = lots[id] ?: r.optInt("lot_size")
          txt(
            r.str("trading_symbol").ifEmpty { r.str("tradingsymbol") } +
              " · " +
              r.str("transaction_type"),
            16,
            true,
          )
          txt(
            r.str("exchange_timestamp").ifEmpty { r.str("order_timestamp") } +
              " IST  ·  " +
              r.str("exchange"),
            13,
          )
          txt(
            "Qty " +
              qty +
              (if (lot > 0 && qty % lot == 0) "  ·  " + (qty / lot) + " lots" else "") +
              "  ·  ₹" +
              fmt(r.optDouble("average_price", r.optDouble("price"))),
            16,
            true,
          )
          txt(r.str("status").ifEmpty { "Filled" } + "  ·  Order " + r.str("order_id"), 13)
        }
      }
      return
    }
    val paper = mode == "paper"
    val spinner = loading(list)
    task(
      {
        if (paper) {
          val pending =
            (api.call("/paper/watch") as J).opt("rows").rows().filter {
              it.str("state") != "filled"
            }
          val closed = api.call("/paper/closures").rows()
          api.call("/paper/orders").rows() + pending + closed
        } else
          (api.call("/live/activity") as J).opt("proposals").rows().filter {
            it.str("mode") == "live"
          }
      },
      {
        list.removeView(spinner)
        message(it)
      },
    ) { rows ->
      list.removeView(spinner)
      fun date(r: J) =
        r.str("closed_at").ifEmpty { r.str("createdAt") }.ifEmpty { r.str("created_at") }
      val filtered =
        rows.filter { r ->
          when (ledgerTab) {
            "Trades" -> r.has("closed_at")
            "Pending" ->
              if (paper) r.str("state") == "waiting"
              else r.str("status") in listOf("submitted", "executing", "reconciliation-required")
            else -> !r.has("closed_at") && r.str("state") != "waiting"
          }
        }
      if (filtered.isEmpty()) list.txt("No matching records")
      for (r in
        filtered
          .sortedByDescending {
            runCatching { java.time.Instant.parse(date(it)).toEpochMilli() }.getOrDefault(0L)
          }
          .take(100)) card {
        val closed = r.has("closed_at")
        val b = r.optJSONObject("order_payload") ?: r
        val state = if (closed) "Closed" else r.str("state").ifEmpty { r.str("status") }
        val qty = b.optDouble("quantity", b.optDouble("qty"))
        val side = if (closed) if (qty > 0) "LONG" else "SHORT" else b.str("side").uppercase()
        txt(r.str("symbol") + "  ·  " + state.uppercase(), 17, true)
        txt(stamp(date(r)), 12)
        divider()
        txt(
          side +
            "  ×  " +
            (if (qty.isFinite())
              java.math.BigDecimal.valueOf(abs(qty)).stripTrailingZeros().toPlainString()
            else "—"),
          14,
          true,
        )
        if (closed) {
          txt(
            "Entry ₹" +
              fmt(r.optDouble("average_price")) +
              "  ·  Exit ₹" +
              fmt(r.optDouble("exit_price"))
          )
          val pnl = r.optDouble("realized_pnl")
          txt("Realized P&L   ₹" + fmt(pnl), 18, true)
            .setTextColor(Color.parseColor(if (pnl >= 0) "#087D60" else "#B32642"))
        } else {
          val rate = b.optDouble("paperRate", 1.0)
          val price = b.optDouble("averageFillPrice", b.optDouble("entry"))
          val unit =
            if (b.str("symbol").contains("USDT")) "USDT "
            else if (b.str("market") == "forex") "USD " else "₹"
          if (price.isFinite())
            txt(
              (if (b.has("averageFillPrice")) "Fill " else "Entry ") + unit + fmt(price / rate),
              16,
              true,
            )
          val sl = b.optDouble("stopLoss", b.optDouble("sl"))
          val tp = b.optDouble("targetPrice", b.optDouble("tp", b.optDouble("takeProfit")))
          if (sl.isFinite() || tp.isFinite())
            txt("Stop " + fmt(sl / rate) + "   ·   Target " + fmt(tp / rate))
          if (state == "waiting") {
            txt("Expires " + stamp(r.str("expires_at")), 13)
            btn("Cancel pending order") {
              confirm("Cancel this entry?", r.str("symbol")) {
                task({
                  api.call(
                    "/paper/watch",
                    obj("action" to "cancel", "mode" to "paper", "id" to r.str("id")),
                  )
                }) {
                  render()
                }
              }
            }
          }
        }
      }
    }
  }

  private fun windowPanel() {
    val live = mode == "live"
    val path = if (live) "/live/review" else "/paper/watch"
    task({ api.call(path) as J }) { result ->
      val plan = result.optJSONObject("window")
      val active =
        plan?.optBoolean("active") == true &&
          runCatching {
              java.time.Instant.parse(plan.str("ends_at")).isAfter(java.time.Instant.now())
            }
            .getOrDefault(false)
      card {
        txt(if (live) "Schedule a Real review" else "Scheduled Paper trading", 19, true)
        if (active && plan != null) {
          txt(
            plan.str("instrument").substringAfterLast('|').substringAfter(':') +
              "  ·  " +
              plan.str("trades") +
              " trades max",
            16,
            true,
          )
          txt(stamp(plan.str("starts_at")) + "  to  " + stamp(plan.str("ends_at")))
          txt(
            "Capital ₹" +
              plan.str("capital") +
              " · Loss ₹" +
              plan.str("loss_cap") +
              " · Goal ₹" +
              plan.str("profit_cap")
          )
          btn(if (live) "Cancel review" else "Stop and cancel pending entries", true) {
            task({ api.call(path, obj("mode" to mode, "action" to "stop")) }) { render() }
          }
        } else {
          txt(
            if (live)
              "Get a reminder for an Indian index. Choose the expiry, strike and lots before placing a real order. This plan does not place trades."
            else
              "Choose an IST window for one market. Only verified 1:3 ideas can queue. A trade is never guaranteed.",
            14,
          )
          val markets = watch.filter { if (live) it.kind == "indian-index" else it.kind != "forex" }
          val pick =
            Spinner(context).apply {
              adapter =
                ArrayAdapter(
                  context,
                  android.R.layout.simple_spinner_dropdown_item,
                  markets.map { it.symbol },
                )
              minimumHeight = dp(48)
            }
          place(pick)
          val zone = java.time.ZoneId.of("Asia/Kolkata")
          val pattern =
            java.time.format.DateTimeFormatter.ofPattern(
                "uuuu-MM-dd HH:mm",
                java.util.Locale.ENGLISH,
              )
              .withResolverStyle(java.time.format.ResolverStyle.STRICT)
          val next = java.time.ZonedDateTime.now(zone).plusMinutes(2)
          txt("Start and end · YYYY-MM-DD HH:mm", 13, true)
          val start = field("Start").apply { setText(next.format(pattern)) }
          val end = field("End").apply { setText(next.plusHours(1).format(pattern)) }
          val capital = field("Capital in INR", true)
          val loss = field("Daily loss cap in INR", true)
          val goal = field("Daily profit goal in INR", true)
          val count = field("Daily trades (1–100)", true)
          txt(
            if (live)
              "These are planning values. Enforced account limits are saved separately below."
            else
              "At 1R the stop moves to entry. At 2R it protects 1R. Limits pause entries. Open positions keep their stops.",
            13,
          )
          btn("Review schedule", true) {
            val market = markets[pick.selectedItemPosition]
            fun time(t: EditText) =
              java.time.LocalDateTime.parse(t.text.toString().trim(), pattern)
                .atZone(zone)
                .toInstant()
                .toEpochMilli()
            val body =
              runCatching {
                  obj(
                    "mode" to mode,
                    "action" to "start",
                    "confirmed" to true,
                    "reviewOnly" to live,
                    "instrument" to market.id,
                    "capital" to capital.text.toString().toDouble(),
                    "loss" to loss.text.toString().toDouble(),
                    "profit" to goal.text.toString().toDouble(),
                    "trades" to count.text.toString().toInt(),
                    "start" to time(start),
                    "end" to time(end),
                  )
                }
                .getOrNull()
            if (body == null) {
              message("Enter dates, capital, loss, profit and a whole number of trades.")
              return@btn
            }
            confirm(
              if (live) "Save Real review?" else "Start automatic Paper entries?",
              market.symbol +
                " · " +
                count.text +
                " trades max\n" +
                start.text +
                " to " +
                end.text +
                " IST\nCapital ₹" +
                capital.text +
                " · Loss ₹" +
                loss.text +
                " · Goal ₹" +
                goal.text +
                (if (live) "\nReminder only. No order will be sent."
                else "\nEntries can fill while the app is closed."),
            ) {
              task({ api.call(path, body) }) { render() }
            }
          }
        }
      }
    }
  }

  private fun risk() {
    windowPanel()
    task({ api.call("/risk/controls?mode=" + mode) as J }) { r ->
      card {
        txt(label + " limits", 19, true)
        txt(
          "Limits apply to new entries. A stop price cannot guarantee the final loss. Keep exits available."
        )
        val inputs = linkedMapOf<String, EditText>()
        for ((k, t) in
          listOf(
            "dailyMaxLoss" to "Daily loss limit",
            "maxTotalExposure" to "Maximum exposure",
            "dailyProfitTarget" to "Daily profit target",
            "maxLossPerTrade" to "Max loss per trade",
            "riskPerTradePct" to "Risk per trade (%)",
            "maxOpenPositions" to "Open positions",
            "maxTradesPerDay" to "Daily trades",
            "minRiskReward" to "Manual minimum reward",
          )) {
          txt(t)
          inputs[k] = field(t, true).apply { setText(r.str(k)) }
        }
        val enabled =
          CheckBox(this@MainActivity).apply {
            text = "Stop at daily loss limit"
            isChecked = r.optBoolean("stopAfterDailyLoss")
            setTextColor(ink)
            buttonTintList = android.content.res.ColorStateList.valueOf(wine)
          }
        place(enabled)
        val stopProfit =
          check("Stop at daily profit target").apply {
            isChecked = r.optBoolean("stopAfterDailyTarget")
          }
        btn("Save limits", true) {
          val body =
            J(r.toString())
              .put("mode", mode)
              .put("stopAfterDailyLoss", enabled.isChecked)
              .put("stopAfterDailyTarget", stopProfit.isChecked)
              .put("autoPaperExecution", false)
          for ((key, v) in inputs) {
            val num = v.text.toString().toDoubleOrNull()
            if (!v.text.isBlank() && (num == null || !num.isFinite() || num < 0)) {
              message("Check " + v.hint)
              return@btn
            }
            body.put(key, num ?: J.NULL)
          }
          task({ api.call("/risk/controls", body, "PUT") }) { message("Limits saved") }
        }
      }
    }
  }

  @Volatile private var brokerOpening = false
  private var managing = ""
  private var upstoxExpired = false

  private fun brokerProblem(issue: String) =
    when (issue) {
      "upstox_segments" ->
        "Upstox reports no active trading segments. Check Trading segments in Upstox."
      "upstox_oauth_state",
      "UDAPI100057" ->
        "Authorization expired or was already used. Start a new connection from Zerion."
      "UDAPI100016" ->
        "Upstox rejected credentials during account linking. Zerion could not obtain a trading session."
      "UDAPI100069",
      "UDAPI100070",
      "UDAPI100068",
      "UDAPI100073" ->
        "Upstox rejected the app configuration. The developer must check the API registration."
      "upstox_token",
      "token_exchange_failed" -> "The Upstox token exchange failed. Check the broker status below."
      else -> "Upstox could not complete account linking. Check the broker status below."
    }

  private var fxResume = false
  private var fxCall: okhttp3.Call? = null
  private var fxSymbol = ""
  private val fxPath = "/brokers/oanda"

  private fun forex() {
    val wait = loading(list)
    task(
      { api.call(fxPath) as J },
      {
        list.removeView(wait)
        list.txt(it)
        list.btn("Retry verification") { render() }
      },
    ) { data ->
      list.removeView(wait)
      val version = data.str("revision")
      val practice = data.str("environment") == "practice"
      fun change(payload: J) {
        payload.put("revision", version)
        task({ api.call(fxPath, payload) }) { render() }
      }
      card {
        txt("OANDA  ·  Forex", 19, true)
        if (version.isEmpty()) {
          txt("Connect a v20 account. Live accounts are read-only.")
          row {
            btn("Create account", w = 1f) { open("https://hub.oanda.com/join") }
            btn("Get token", true, 1f) { open("https://www.oanda.com/account/tpa/personal_token") }
          }
          btn("Watch token guide  ↗  YouTube") {
            open("https://www.youtube.com/watch?v=bWanpbBsnkk")
          }
          txt(
            "After login, open Manage API Access. Your token can access all subaccounts. Zerion stores it encrypted and uses the selected ID.",
            13,
          )
          val id = field("Account ID")
          val token =
            field("Personal access token", secret = true).apply {
              isSaveEnabled = false
              importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO
            }
          val live =
            CheckBox(this@MainActivity).apply {
              text = "Live account  ·  Read only"
              setTextColor(ink)
            }
          place(live)
          btn("Verify & connect", true) {
            val payload =
              obj(
                "action" to "connect",
                "account" to id.text.toString().trim(),
                "token" to token.text.toString().trim(),
                "environment" to if (live.isChecked) "live" else "practice",
              )
            token.text.clear()
            change(payload)
          }
        } else {
          txt(data.str("environment").uppercase() + "   " + data.str("masked"), 14, true)
          if (data.optBoolean("connected")) {
            txt("✓  Account verified")
            txt(
              if (practice) "Practice orders only  ·  Plan required" else "Live execution disabled"
            )
            txt(
              "Balance " +
                data.str("balance") +
                " " +
                data.str("currency") +
                "   ·   Available margin " +
                data.str("margin")
            )
            txt(
              "Open trades " +
                data.str("open") +
                "   ·   P&L " +
                data.str("pnl") +
                " " +
                data.str("currency")
            )
          } else txt(data.str("issue"), 15, true)
          row {
            btn("Recheck", w = 1f) { render() }
            btn("Disconnect", w = 1f) {
              AlertDialog.Builder(this@MainActivity)
                .setMessage(
                  "Remove the saved token and schedule? Submitted orders and open trades stay at OANDA."
                )
                .setNegativeButton("Back", null)
                .setPositiveButton("Disconnect") { _, _ -> change(obj("action" to "disconnect")) }
                .show()
            }
          }
        }
      }
      val plan = data.optJSONObject("plan")
      if (plan != null)
        card {
          txt("Practice plan  ·  " + plan.str("instrument") + "  " + plan.str("side"), 16, true)
          fun time(key: String) =
            stamp(java.time.Instant.ofEpochMilli(plan.getLong(key)).toString())
          txt(time("start") + "  —  " + time("end"))
          txt(
            plan.str("units") +
              " units  ·  Entry " +
              plan.str("entry") +
              "  ·  SL " +
              plan.str("stop") +
              "  ·  TP " +
              plan.str("target")
          )
          txt(
            "Attempts " +
              plan.str("count") +
              " / " +
              plan.str("maxTrades") +
              "  ·  " +
              plan.str("result")
          )
          if (System.currentTimeMillis() >= plan.getLong("end")) txt("Window ended")
          btn("Stop future entries & remove plan") { change(obj("action" to "stop")) }
        }
      val names = data.optJSONArray("instruments") ?: return@task
      val all = (0 until names.length()).map { names.getString(it) }
      if (all.isEmpty()) {
        list.txt("No instruments available")
        return@task
      }
      if (fxSymbol !in all) fxSymbol = all.first()
      val name = fxSymbol
      card {
        txt("Instruments  ·  " + all.size, 16, true)
        val input = field("Search pairs, metals or indices")
        val results = box()
        place(results)
        var limit = 6
        fun showMatches() {
          results.removeAllViews()
          val q = input.text.toString().uppercase().filter { it.isLetterOrDigit() }
          val matches = all.filter { it.replace("_", "").contains(q) }
          matches.take(limit).chunked(2).forEach { group ->
            results.row {
              for (item in group) btn(item.replace("_", "/"), item == name, 1f) {
                fxSymbol = item
                render()
              }
            }
          }
          if (matches.size > limit)
            results.btn("Show more") {
              limit += 20
              showMatches()
            }
          if (matches.isEmpty()) results.txt("No matching instruments")
        }
        input.addTextChangedListener(
          object : android.text.TextWatcher {
            override fun afterTextChanged(s: android.text.Editable?) {
              limit = 6
              showMatches()
            }

            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}

            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
          }
        )
        showMatches()
      }
      card {
        txt(name.replace("_", "/") + "   ·   5 min   ·   Mid", 17, true)
        val status = txt("Loading OANDA prices…")
        val plot = Candles(this@MainActivity, 5)
        plot.fxPrecision = data.optJSONObject("precision")?.optInt(name, 5) ?: 5
        place(plot)
        plot.layoutParams.height = dp(325)
        val path =
          fxPath +
            "?instrument=" +
            Uri.encode(name) +
            "&connection=" +
            Uri.encode(data.str("connection"))
        var last = 0L
        updates.add {
          if (
            last > 0L && System.currentTimeMillis() - last > 20000 && status.text.startsWith("Live")
          )
            status.text = status.text.toString().replaceFirst("Live", "Last quote")
        }
        fun price(q: J) {
          val t = java.time.Instant.parse(q.str("time")).toEpochMilli()
          if (t < last) return
          last = t
          val label =
            if (!q.optBoolean("tradeable")) "Not tradeable"
            else if (Tick(1.0, t).fresh()) "Live" else "Last quote"
          status.text =
            label +
              "  ·  " +
              stamp(q.str("time")) +
              "\nBid " +
              q.str("bid") +
              "    Ask " +
              q.str("ask")
          plot.tick(Tick((q.getDouble("bid") + q.getDouble("ask")) / 2, t))
        }
        val generation = rev
        fun stream() {
          if (rev != generation || !this@MainActivity.foreground) return
          val call = api.oandaStream(path)
          fxCall = call
          Thread {
              val ok =
                runCatching {
                    call.execute().use { res ->
                      if (!res.isSuccessful) return@use false
                      val reader = res.body!!.source()
                      while (!call.isCanceled()) {
                        val q = J(reader.readUtf8Line() ?: break)
                        ui.post { if (call === fxCall) price(q) }
                      }
                      true
                    }
                  }
                  .getOrDefault(false)
              ui.post {
                if (call === fxCall && rev == generation && this@MainActivity.foreground) {
                  if (!ok) status.text = "Feed interrupted  ·  Reconnecting"
                  ui.postDelayed({ if (call === fxCall) stream() }, if (ok) 500L else 5000L)
                }
              }
            }
            .start()
        }
        task({ api.call(path) as J }, { status.text = it }) { r ->
          val bars = r.opt("bars").rows()
          plot.history(bars)
          status.text =
            bars.lastOrNull()?.let {
              "Last candle  ·  " + it.str("close") + "  ·  " + stamp(it.str("time"))
            } ?: "Waiting for quote"
          r.optJSONObject("quote")?.let { price(it) }
          stream()
        }
        btn("Refresh account & prices") { render() }
      }
      if (practice && plan == null && name.endsWith("_" + data.str("currency")))
        card {
          txt("Schedule a practice entry", 17, true)
          txt(
            "IST  ·  On each scan, buy on a return from above or sell on a return from below. Only when the account has no open trades or orders. Stops can slip."
          )
          val date = field("Date  YYYY-MM-DD")
          val start = field("Start  HH:mm")
          val end = field("End  HH:mm")
          val side =
            Switch(this@MainActivity).apply {
              text = "Sell instead of buy"
              setTextColor(ink)
            }
          place(side)
          val fields =
            listOf(
                "units" to "Units",
                "entry" to "Entry limit",
                "stop" to "Stop loss",
                "target" to "Take profit",
                "capital" to "Max notional • " + data.str("currency"),
                "risk" to "Planned risk across all attempts",
                "maxTrades" to "Max attempts",
              )
              .associate { it.first to field(it.second, numeric = true) }
          btn("Review practice plan", true) {
            fun time(f: EditText) =
              java.time.LocalDateTime.parse(date.text.toString() + "T" + f.text.toString())
                .atZone(java.time.ZoneId.of("Asia/Kolkata"))
                .toInstant()
                .toEpochMilli()
            val payload =
              runCatching {
                  obj(
                    "action" to "schedule",
                    "consent" to true,
                    "instrument" to name,
                    "start" to time(start),
                    "end" to time(end),
                    "side" to if (side.isChecked) "SELL" else "BUY",
                  )
                }
                .getOrNull()
            if (payload == null) message("Use YYYY-MM-DD and 24-hour HH:mm in IST")
            else {
              fields.forEach { (key, v) -> payload.put(key, v.text.toString()) }
              AlertDialog.Builder(this@MainActivity)
                .setTitle("Authorise practice orders?")
                .setMessage(
                  payload.str("side") +
                    " " +
                    name +
                    " • " +
                    date.text +
                    " " +
                    start.text +
                    "–" +
                    end.text +
                    " IST\n" +
                    fields.values.joinToString("\n") { it.hint.toString() + "  " + it.text } +
                    "\nMay run while Zerion is closed."
                )
                .setNegativeButton("Edit", null)
                .setPositiveButton("Authorise") { _, _ -> change(payload) }
                .show()
            }
          }
        }
      else if (practice && plan == null)
        list.txt("Practice schedules require a pair quoted in " + data.str("currency"))
    }
  }

  private fun brokers() {
    list.btn("OANDA  ·  Account, prices & plans", true) { go("OANDA") }
    val placeholder = loading(list)
    task(
      { (api.call("/brokers") as J).opt("connections").rows() },
      {
        list.removeView(placeholder)
        message(it)
        list.btn("Retry") { render() }
      },
    ) { rows ->
      list.removeView(placeholder)
      for (b in listOf("upstox", "coindcx", "exness-mt5")) card {
        val existing = rows.find { it.str("broker_key") == b }
        val issue = if (b == "upstox") existing?.str("connectionIssue").orEmpty() else ""
        val inactive = b == "upstox" && existing?.str("connectionIssue") == "segments_inactive"
        val expired = b == "upstox" && (upstoxExpired || existing?.str("status") == "expired")
        row {
          txt(
            when (b) {
              "upstox" -> "Upstox"
              "coindcx" -> "CoinDCX"
              else -> "Exness MT5"
            },
            17,
            true,
            1f,
          )
          txt(
              if (inactive) "Segments inactive"
              else if (issue.isNotBlank()) "Link failed"
              else if (expired) "Session ended"
              else
                when (existing?.str("status")) {
                  "connected" -> "Connected"
                  "authorizing" -> "Finish sign-in"
                  null,
                  "" -> "Not linked"
                  else -> "Needs attention"
                },
              13,
              true,
            )
            .setTextColor(wine)
        }
        divider()
        if (inactive) {
          txt("Upstox reported no active trading segments (UDAPI100058).", 15, true)
          txt(
            "Open Upstox → profile icon → Trading segments. Check the segment you need. If it already shows Active, contact Upstox support with this code.",
            14,
          )
          btn("Upstox segment help") {
            open("https://upstox.com/help-center/my-account/fando-and-commodity-segment/")
          }
          txt("Once active, reconnect below.", 13)
        } else if (issue.isNotBlank()) {
          txt(brokerProblem(issue), 15, true)
          if (issue.matches(Regex("UDAPI[0-9]{4,7}"))) {
            txt("Upstox reference · " + issue, 14).setTextIsSelectable(true)
            btn("Upstox help centre") { open("https://upstox.com/help-center/") }
          }
        }
        val identity =
          listOf(existing?.str("accountName"), existing?.str("maskedId"))
            .filterNot { it.isNullOrBlank() }
            .joinToString("  ·  ")
        if (identity.isNotBlank()) txt(identity, 15, true)
        val connected = !expired && existing?.str("status") == "connected"
        if (b == "upstox" && existing?.str("status") != "authorizing") awaitingBroker = false
        if (connected) {
          btn("View account", true) { go("Account") }
          btn("Manage connection") {
            managing = b
            render()
          }
          if (managing != b) return@card
        }
        if (b == "upstox")
          btn(
            if (inactive || expired) "Reconnect Upstox"
            else if (connected) "Change Upstox account" else "Connect Upstox account",
            true,
          ) {
            if (brokerOpening) return@btn
            brokerOpening = true
            task({
              try {
                api.call("/brokers", obj("brokerKey" to "upstox", "nativeReturn" to true)) as J
              } finally {
                brokerOpening = false
              }
            }) { resp ->
              val url = Uri.parse(resp.str("authorizationUrl"))
              if (url.scheme == "https" && url.host == "api.upstox.com") {
                awaitingBroker = true
                open(url.toString())
              } else message("Authorization unavailable")
            }
          }
        else {
          val mt = b == "exness-mt5"
          if (!mt) {
            btn("Open CoinDCX API dashboard", true) { open("https://coindcx.com/api-dashboard") }
            row {
              btn("Create account", w = 1f) { open("https://coindcx.com/signup") }
              btn("Video guide ↗", w = 1f) { open("https://www.youtube.com/watch?v=XDb7hFgEylE") }
            }
            btn("Official API key guide") {
              open(
                "https://coindcx.com/api/help/API%20Dashboard/Generation%20of%20Key%20and%20Secret"
              )
            }

            txt(
              "Bind only the verified IP below. Keep withdrawals off. Enter OTP only on CoinDCX.",
              13,
            )
            val ip = txt("Checking fixed IP…")
            task(
              { api.call("/brokers/config-status") as J },
              { ip.text = "IP check unavailable" },
            ) { data ->
              val verified = data.optJSONObject("coindcx")?.str("fixedIp").orEmpty()
              ip.text =
                if (verified.isBlank()) "No verified outbound IP for binding."
                else "Bind this IP  ·  " + verified
              ip.setTextIsSelectable(true)
            }
          }
          if (existing != null)
            btn("Reconnect saved account") {
              task({
                if (mt) api.call("/brokers/mt5-verify", J())
                else api.call("/brokers", obj("brokerKey" to b, "reuseSaved" to true))
              }) {
                render()
              }
            }
          val id = field(if (mt) "Login" else "API key", secret = !mt)
          val secret = field(if (mt) "Trading password" else "API secret", secret = true)
          val server = if (mt) field("Exact MT5 server") else null
          val real =
            CheckBox(this@MainActivity).apply {
              text = "Real MT5 account"
              setTextColor(ink)
              buttonTintList = android.content.res.ColorStateList.valueOf(wine)
            }
          if (mt) place(real)
          btn(if (mt) "Connect MT5 account" else "Link API key", true) {
            val payload =
              obj(
                "brokerKey" to b,
                (if (mt) "mt5Login" else "apiKey") to id.text.toString().trim(),
                (if (mt) "mt5Password" else "apiSecret") to secret.text.toString(),
                "mt5Server" to server?.text?.toString(),
                "mt5Environment" to if (real.isChecked) "real" else "demo",
              )
            secret.text.clear()
            task({ api.call("/brokers", payload) }) {
              managing = ""
              render()
            }
          }
        }
      }
    }
  }

  private fun pollAlerts(v: Int) {
    if (v != rev || !signed || !foreground) return
    task({ (api.call("/notifications/inbox") as J).opt("notifications").rows() }, {}) { rows ->
      if (foreground) postInbox(this, rows, 1200000L)
    }
  }

  override fun onRequestPermissionsResult(
    requestCode: Int,
    permissions: Array<out String>,
    grantResults: IntArray,
  ) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    if (requestCode == 1 && signed) {
      offerSession()
      scheduleInbox(this)
      if (page == "Alerts") render()
    }
  }

  private var alertFilter = "All"

  private fun alerts() {
    if (
      Build.VERSION.SDK_INT >= 33 &&
        checkSelfPermission("android.permission.POST_NOTIFICATIONS") != 0
    )
      list.btn("Enable device alerts") {
        requestPermissions(arrayOf("android.permission.POST_NOTIFICATIONS"), 1)
      }
    if (getSystemService(android.app.NotificationManager::class.java).areNotificationsEnabled()) {
      card {
        val prefs = getSharedPreferences("ui", 0)
        check("Background notifications").apply {
          isChecked = prefs.getBoolean("background", true)
          setOnCheckedChangeListener { _, enabled ->
            prefs.edit().putBoolean("background", enabled).apply()
            if (enabled) offerSession() else cancelInbox(this@MainActivity)
          }
        }
        txt("Trade ideas, fills and risk alerts · Device settings", 13, true).apply {
          minHeight = dp(44)
          setOnClickListener { notices() }
        }
      }
    } else if (
      Build.VERSION.SDK_INT < 33 ||
        checkSelfPermission("android.permission.POST_NOTIFICATIONS") == 0
    )
      list.btn("Notification settings") { notices() }
    list.txt("The scanner runs on the server. Android may delay background delivery.")
    list.row {
      btn("Trade ideas", true, 1f) { go("Ideas") }
      btn("Mark all read", w = 1f) {
        task({ api.call("/notifications/inbox", obj("all" to true), "PATCH") }) { render() }
      }
    }
    val filters = listOf("All", "Ideas", "Orders", "Risk")
    list.chips {
      filters.forEach { tag ->
        btn(tag, alertFilter == tag) {
          alertFilter = tag
          render()
        }
      }
    }
    task({ (api.call("/notifications/inbox") as J).opt("notifications").rows() }) { events ->
      val rows =
        events.filter { e ->
          val k = e.str("kind")
          val category =
            when {
              k.contains("opportunity") || e.str("id").startsWith("watch:") -> "Ideas"
              k.contains("order") || k.contains("position") -> "Orders"
              else -> "Risk"
            }
          alertFilter == "All" || alertFilter == category
        }
      if (rows.isEmpty()) list.txt("No recent alerts")
      rows.take(30).forEach { r ->
        card {
          txt(r.str("title"), 16, true)
          txt(r.str("body"))
          txt(stamp(r.str("created_at")), 12)
          if (r.str("kind") == "agent-opportunity") btn("Review idea", true) { go("Ideas") }
          if (r.str("read_at").isBlank() && !r.str("id").startsWith("watch:"))
            btn("Mark read") {
              val mark = this.getChildAt(this.childCount - 1)
              mark.visibility = View.GONE
              task(
                { api.call("/notifications/inbox", obj("id" to r.str("id")), "PATCH") },
                {
                  mark.visibility = View.VISIBLE
                  message(it)
                },
              ) {
                render()
              }
            }
        }
      }
    }
  }

  private fun scan() {
    if (busy) return
    val v = rev
    busy = true
    notice.text = "Scanning six markets…"
    notice.visibility = View.VISIBLE
    Thread {
        val r = runCatching { api.call("/agents/scan-now", J()) }
        ui.post {
          busy = false
          if (v == rev) {
            go("Ideas")
            if (r.isFailure) message("Scan unavailable. Showing saved ideas.")
          }
        }
      }
      .start()
  }

  private fun ideas() {
    list.txt("NIFTY · BANKNIFTY · Gold · BTC · ETH · SOL", 14, true)
    list.btn("Scan for 1:3 setups", true) { scan() }
    val strict = true
    list.txt("Newest first  ·  IST  ·  10-minute entry window", 13)
    if (mode == "paper")
      list.row {
        btn("Pending orders", false, 1f) {
          ledgerTab = "Pending"
          go("History")
        }
        btn("Schedule", false, 1f) { go("Risk") }
      }
    else list.btn("Schedule a Real review", false) { go("Risk") }
    val loader = loading(list)
    val path = "/agents/opportunities?mode=" + mode + "&strict=" + if (strict) "1" else "0"
    task(
      { api.call(path) as J },
      {
        list.removeView(loader)
        message(it)
      },
    ) { pageData ->
      list.removeView(loader)
      val rows = pageData.opt("opportunities").rows()
      val latest = pageData.opt("health").rows()
      for (run in latest) {
        val at =
          runCatching {
              java.time.Instant.parse(run.str("scanned_at"))
                .atZone(java.time.ZoneId.of("Asia/Kolkata"))
                .format(java.time.format.DateTimeFormatter.ofPattern("dd MMM HH:mm"))
            }
            .getOrDefault("—")
        list.txt(
          (if (run.str("source") == "scheduled") "Automatic" else "Manual") +
            "  ·  " +
            at +
            " IST  ·  " +
            run.str("quotes") +
            "/" +
            run.str("symbols") +
            " quotes",
          13,
        )
      }
      if (latest.isEmpty()) list.txt("No scan report yet. Scan now to check prices.")

      for (w in pageData.opt("watching").rows()) card {
        txt(w.str("symbol") + "  ·  Watch only", 17, true)
        txt(stamp(w.str("generated_at")), 13)
        txt(w.str("side").uppercase() + " scenario  ·  1:3", 15, true)
        txt(
          "Entry " +
            w.str("entry_price") +
            "  ·  Stop " +
            w.str("stop_loss") +
            "  ·  Target " +
            w.str("target_price")
        )
        txt("Unverified price structure. No order can be placed from this watch.", 13)
        btn("View chart") {
          watch
            .firstOrNull { it.symbol == w.str("symbol") }
            ?.let {
              selected = it
              go("Chart")
            }
        }
      }
      val prefs = getSharedPreferences("declined", 0)
      var n = 0
      for (r in rows.sortedByDescending { it.str("generated_at") }) {
        val id = r.str("id")
        if (prefs.getBoolean(id, false)) continue
        val p = r.optJSONObject("analysis")?.optJSONObject("tradePlan") ?: continue
        val target = p.optJSONArray("targets")?.optDouble(0) ?: continue
        val entry = p.optDouble("entry")
        val sl = p.optDouble("stopLoss")
        if (
          !(p.optDouble("riskReward") >= 3 &&
            p.optDouble("qualityScore") >= 74 &&
            r.optDouble("confidence") >= 70 &&
            target > 0 &&
            entry > 0 &&
            sl > 0)
        )
          continue
        n++
        val c = card {
          txt(r.str("symbol") + " · " + p.str("side").uppercase(), 19, true)
          txt("Suggested  " + stamp(r.str("generated_at")), 13, true)
          txt("Expires  " + stamp(r.str("expires_at")), 13)
          txt(r.str("reason").substringBefore(" · RSI").take(110))
          divider()
          txt(
            "Entry " +
              fmt(entry) +
              "   SL " +
              fmt(sl) +
              "\nTarget " +
              fmt(target) +
              "   R:R 1:" +
              fmt(p.optDouble("riskReward"))
          )
          if (
            p.str("probabilityState") != "calibrated" ||
              p.optInt("probabilitySample") < 40 ||
              !p.optDouble("probability").isFinite()
          )
            txt("Not enough history to estimate a win rate.", 13)
          else
            txt(
              "Historical estimate " +
                fmt(p.optDouble("probability")) +
                "%  ·  " +
                p.optInt("probabilitySample") +
                " outcomes",
              13,
            )
          val q = field("Quantity", true)
          r.optJSONObject("sizing")?.let { s ->
            q.setText(s.str("quantity"))
            val risk = txt("")
            fun updateRisk() {
              val loss =
                s.optDouble("riskInr") * (q.text.toString().toDoubleOrNull() ?: Double.NaN) /
                  s.optDouble("quantity")
              risk.text =
                if (loss.isFinite() && loss > 0)
                  "Risk ₹" +
                    fmt(loss) +
                    "   Potential ₹" +
                    fmt(loss * abs((target - entry) / (sl - entry))) +
                    " before costs"
                else "Check quantity"
            }
            q.observe { updateRisk() }
            updateRisk()
          }
          if (
            mode == "live" &&
              (p.str("instrumentId").contains("NSE_INDEX") ||
                p.str("instrumentId").startsWith("coindcx:"))
          )
            btn("Choose an executable contract") {
              val ref = watch.firstOrNull { it.id == p.str("instrumentId") }
              if (ref?.kind == "indian-index") {
                underlying = ref.symbol
                expiry = ""
                go("Options")
              } else {
                if (ref != null) selected = ref
                go("Chart")
              }
            }
          else
            btn("Review " + label + " order", true) {
              val units = q.text.toString().toDoubleOrNull()
              if (units == null || units <= 0 || !units.isFinite()) {
                message("Enter quantity")
                return@btn
              }
              review(
                "/agents/opportunities/" + Uri.encode(id) + "/approve",
                obj(
                  "strict" to strict,
                  "symbol" to r.str("symbol"),
                  "quantity" to units,
                  "entry" to entry,
                  "side" to p.str("side"),
                  "stopLoss" to sl,
                  "takeProfit" to target,
                ),
              )
            }
          btn("Decline") {
            prefs.edit().putBoolean(id, true).apply()
            render()
          }
        }
        val duration =
          runCatching {
              java.time.Instant.parse(r.str("expires_at")).toEpochMilli() -
                System.currentTimeMillis()
            }
            .getOrDefault(0L)
        ui.postDelayed({ c.visibility = View.GONE }, max(0L, duration))
      }
      if (n == 0)
        list.txt(
          if (strict)
            "No qualifying setup. Alerts require a 90% historical estimate from at least 40 comparable observations. Future outcomes can differ."
          else "No active 1:3 setup. Only fresh, qualified market signals appear here."
        )
    }
  }

  private var threadId: String? = null
  private var newChat = false
  private var note: String? = null
  private var attachLabel = ""
  private var offset = 0
  private var aiBusy = false

  private fun resetChat(id: String? = null) {
    threadId = id
    newChat = id == null
    offset = 0
    image = null
    prompt = ""
    note = null
    attachLabel = ""
    aiBusy = false
  }

  private fun conversations(start: Int = 0) {
    task({ api.call("/ai/threads?offset=" + start) as J }) { r ->
      val chats = r.opt("chats").rows()
      val total = r.optInt("total")
      val labels = mutableListOf("＋  New conversation")
      if (start > 0) labels.add("Earlier page")
      val first = labels.size
      labels.addAll(
        chats.map {
          it.str("title").replace("\n", " ").take(64) +
            "\n" +
            it.str("questions") +
            " questions   ·   " +
            stamp(it.str("updated_at"))
        }
      )
      if (start + chats.size < total) labels.add("More conversations")
      AlertDialog.Builder(this)
        .setTitle("Conversations  ·  " + total)
        .setItems(labels.toTypedArray()) { _, which ->
          when {
            which == 0 -> {
              resetChat()
              render()
            }
            which < first -> conversations(max(0, start - 20))
            which >= first + chats.size -> conversations(start + 20)
            else -> {
              resetChat(chats[which - first].str("thread_id"))
              render()
            }
          }
        }
        .show()
    }
  }

  private fun ai() {
    val root = list
    root.setPadding(dp(14), dp(8), dp(14), dp(10))
    root.row {
      icon("Back") { back() }
      txt("Alex", 20, true, 1f)
      btn("Chats") { if (!aiBusy) conversations() }
      btn("+", true) {
          if (!aiBusy) {
            resetChat()
            render()
          }
        }
        .contentDescription = "New conversation"
    }
    val quota = root.txt("Trading assistant  ·  30 questions per day", 13)
    quota.setTextColor(wine)
    val log = box().apply { setPadding(dp(2), dp(8), dp(2), dp(8)) }
    val panel = ScrollView(this).apply { addView(log) }
    root.addView(panel, LinearLayout.LayoutParams(-1, 0, 1f))
    fun bottom() {
      panel.post { panel.fullScroll(View.FOCUS_DOWN) }
    }
    fun append(who: String, body: String) {
      val user = who == "user"
      log.txt(if (user) "You" else "Alex", 12, true).apply {
        gravity = if (user) Gravity.END else Gravity.START
      }
      log.txt(body.replace("**", "").trim(), 15).apply {
        setTextIsSelectable(true)
        setPadding(dp(15), dp(13), dp(15), dp(13))
        finishAs(if (user) Finish.ACTIVE else Finish.PANEL)
        setTextColor(if (user) ivory else ink)
        (layoutParams as LinearLayout.LayoutParams).apply {
          if (user) marginStart = dp(30) else marginEnd = dp(14)
        }
      }
    }
    fun update(r: J) {
      quota.text = r.optInt("remaining").toString() + " of 30 left   ·   Resets at midnight IST"
    }
    val info = root.txt("", 13).apply { visibility = View.GONE }
    fun hint(s: String) {
      info.text = s
      info.visibility = if (s.isBlank()) View.GONE else View.VISIBLE
    }
    if (image != null) {
      val thumb =
        ImageView(this).apply {
          contentDescription = "Chart preview"
          scaleType = ImageView.ScaleType.FIT_CENTER
        }
      root.addView(thumb, LinearLayout.LayoutParams(-1, dp(82)))
      val file = image!!
      task(
        {
          val data = android.util.Base64.decode(file, android.util.Base64.DEFAULT)
          BitmapFactory.decodeByteArray(
            data,
            0,
            data.size,
            BitmapFactory.Options().apply { inSampleSize = 4 },
          )
        },
        {},
      ) {
        thumb.setImageBitmap(it)
      }
    }
    if (image != null || note != null)
      root.row {
        txt(attachLabel.ifBlank { "Chart attached" }, 13, true, 1f)
        btn("Remove") {
          if (!aiBusy) {
            image = null
            note = null
            attachLabel = ""
            render()
          }
        }
      }
    val input =
      root.field("Ask about a chart, trade or risk").apply {
        inputType =
          InputType.TYPE_CLASS_TEXT or
            InputType.TYPE_TEXT_FLAG_MULTI_LINE or
            InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
        maxLines = 4
        setText(prompt)
        observe { prompt = it }
      }
    val actions = box(true)
    root.place(actions)
    actions.btn("Attach", w = 1f) {
      if (!aiBusy)
        runCatching {
            startActivityForResult(
              Intent(Intent.ACTION_OPEN_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("*/*")
                .putExtra(
                  Intent.EXTRA_MIME_TYPES,
                  arrayOf("image/*", "text/plain", "text/csv", "application/pdf"),
                ),
              17,
            )
          }
          .onFailure { hint("File picker unavailable.") }
    }
    actions.btn("Ideas", w = 1f) { go("Ideas") }
    val send =
      actions.btn("Send", true, 1f) {
        if (aiBusy) return@btn
        if (prompt.isBlank() && image == null && note == null) {
          hint("Ask a trading question or attach a chart.")
          return@btn
        }
        val q =
          prompt.trim().ifBlank {
            if (note != null) "Review this trading file for risk and patterns."
            else "Analyze this chart. Give entry, stop and target."
          }
        if (
          image == null &&
            note == null &&
            Regex(
                "^(?:please )?(?:execute (?:a |this |my )?(?:trade|order)|place (?:a |this |my )?(?:trade|order)|trade karo|trade lo|find a setup)[.! ]*$",
                RegexOption.IGNORE_CASE,
              )
              .matches(q)
        ) {
          input.text.clear()
          scan()
          return@btn
        }
        val data = obj("threadId" to threadId, "message" to q, "image" to image, "file" to note)
        aiBusy = true
        input.isEnabled = false
        hint("Analyzing…")
        task(
          { api.call("/ai/chat", data) as J },
          {
            aiBusy = false
            input.isEnabled = true
            hint(it)
          },
        ) { r ->
          aiBusy = false
          input.isEnabled = true
          if (threadId == null || offset != 0) log.removeAllViews()
          append("user", q)
          append("assistant", r.optJSONObject("result")?.str("message").orEmpty())
          image = null
          note = null
          attachLabel = ""
          input.text.clear()
          offset = 0
          update(r)
          if (r.optBoolean("saved")) {
            newChat = false
            threadId = r.str("threadId")
            render()
          } else {
            hint("This reply could not be saved.")
            bottom()
          }
        }
      }
    send.isEnabled = false
    val url = "/ai/chat?offset=" + offset + (threadId?.let { "&thread=" + Uri.encode(it) } ?: "")
    val skeleton = loading(log)
    task(
      { api.call(url) as J },
      {
        log.removeView(skeleton)
        hint(it)
        log.btn("Retry") { render() }
      },
    ) { r ->
      log.removeView(skeleton)
      val history = if (newChat) emptyList() else r.opt("messages").rows()
      if (!newChat) threadId = r.str("threadId").ifBlank { null }
      if (!newChat && r.optBoolean("more"))
        log.btn("Earlier messages") {
          offset += 40
          render()
        }
      if (history.isEmpty()) {
        log.txt("What are you trading?", 23, true)
        log.txt("Read a chart, compare setups or review a trading journal.")
        for (q in
          listOf(
            "What is the NIFTY trend?",
            "Explain stop loss with an example",
            "Find a setup",
          )) log.btn(q) {
          input.setText(q)
          input.setSelection(q.length)
        }
        log.txt(
          "Attach an image, TXT, CSV or the first page of a PDF. Remove account details before sending.",
          13,
        )
      } else history.forEach { append(it.str("role"), it.str("content")) }
      if (offset > 0)
        log.btn("Newer messages") {
          offset -= 40
          render()
        }
      update(r)
      send.isEnabled = r.optInt("remaining") > 0 && offset == 0
      if (history.isNotEmpty()) bottom()
    }
  }

  @Deprecated("System file picker")
  override fun onActivityResult(request: Int, result: Int, data: Intent?) {
    super.onActivityResult(request, result, data)
    val uri = data?.data ?: return
    if (!signed || request != 17 || result != RESULT_OK || uri.scheme != "content") return
    task({ attachment(this, uri) }, { message(it) }) { a ->
      note = a.note
      image = a.jpeg
      attachLabel = a.label
      render()
    }
  }

  private fun signOut() {
    signed = false
    retryCount = 0
    awaitingBroker = false
    upstoxExpired = false
    feed.stop()
    events.stop()
    cancelInbox(this)
    feed.ticks.clear()
    managing = ""
    resetChat()
    tickets.clear()
    drawings.clear()
    lastAction = ""
    lots.clear()
    selected = watch.first()
    masked = false
    section = "Active"
    mode = "paper"
    page = "Home"
    stack.clear()
    restoring = true
    render()
    task({ api.clear() }) {
      restoring = false
      render()
    }
  }

  private fun account() {
    list.btn("Connect a broker", true) {
      managing = ""
      go("Brokers")
    }
    if (mode == "paper")
      card {
        val funds = txt("Paper account", 17, true)
        task({ api.call("/paper/account") as J }) { a ->
          funds.text = "Paper equity   " + if (masked) "••••" else "₹" + fmt(a.optDouble("equity"))
        }
      }
    else positions(true)
    task({ api.call("/profile") as J }) { r ->
      card {
        val full = r.str("full_name").ifBlank { "Zerion member" }
        row {
          txt(
              full
                .split(" ")
                .filter { it.isNotBlank() }
                .take(2)
                .joinToString("") { it.take(1).uppercase() },
              20,
              true,
            )
            .apply {
              minWidth = dp(60)
              minHeight = dp(60)
              gravity = Gravity.CENTER
              finishAs(Finish.ACTIVE)
              setTextColor(ivory)
            }
          place(
            box().apply {
              txt(full, 20, true)
              txt("Zerion X1   ·   " + label, 13)
            },
            1f,
          )
        }
        divider()
        txt("Display name", 13, true)
        val name = field("Full name").apply { setText(r.str("full_name")) }
        txt("Time zone", 13, true)
        val zone =
          field("Time zone").apply { setText(r.str("timezone").ifBlank { "Asia/Kolkata" }) }
        var currency = r.str("base_currency").ifBlank { "INR" }
        val money = btn("Display preference  ·  " + currency) {}
        money.setOnClickListener {
          val opts = arrayOf("INR", "USD", "USDT")
          AlertDialog.Builder(this@MainActivity)
            .setTitle("Preferred currency")
            .setItems(opts) { _, i ->
              currency = opts[i]
              money.text = "Display preference  ·  " + currency
            }
            .show()
        }
        var profile = r.str("risk_profile").ifBlank { "balanced" }
        val pick = btn("Risk profile  ·  " + profile) {}
        pick.setOnClickListener {
          val choices = arrayOf("conservative", "balanced", "aggressive")
          AlertDialog.Builder(this@MainActivity)
            .setTitle("Risk profile")
            .setItems(choices) { _, i ->
              profile = choices[i]
              pick.text = "Risk profile  ·  " + profile
            }
            .show()
        }
        btn("Save profile", true) {
          val z = zone.text.toString().trim()
          if (name.text.isBlank() || z !in java.time.ZoneId.getAvailableZoneIds()) {
            message("Check name and time zone")
            return@btn
          }
          val payload =
            J(r.toString())
              .put("full_name", name.text.toString().trim())
              .put("timezone", z)
              .put("risk_profile", profile)
              .put("base_currency", currency)
          task({ api.call("/profile", payload, "PUT") }) { message("Profile saved") }
        }
      }
    }
    card {
      txt("Trading accounts", 18, true)
      row {
        btn("Brokers", w = 1f) { go("Brokers") }
        btn("Risk limits", w = 1f) { go("Risk") }
      }
      if (mode == "paper") {
        divider()
        txt("Paper capital  ·  INR", 16, true)
        val amount = field("Starting balance", true)
        task({ api.call("/paper/account") as J }) { a ->
          if (amount.text.isBlank()) amount.setText(a.str("startingBalance"))
        }
        btn("Change capital") {
          val n = amount.text.toString().toDoubleOrNull()
          if (n == null || n !in 1000.0..100000000.0) {
            message("Enter ₹1,000 to ₹100,000,000")
            return@btn
          }
          confirm("Change paper capital?", "Set starting balance to ₹" + fmt(n)) {
            task({ api.call("/paper/account", obj("startingBalance" to n), "PATCH") }) {
              go("Home")
            }
          }
        }
      }
    }
    card {
      txt("Privacy & notifications", 17, true)
      btn("Notification settings") { notices() }
      legal()
    }
    list.btn("Sign out") { confirm("Sign out?", "Your positions will remain open.") { signOut() } }
  }

  private var underlying = "NIFTY 50"
  private var expiry = ""
  private val lots = mutableMapOf<String, Int>()

  private fun options() {
    fun selectKey(key: String) {
      if (key.isBlank()) return
      underlying = key.trim().uppercase()
      expiry = ""
      render()
    }
    list.chips {
      for (key in
        listOf(
          "NIFTY 50",
          "BANKNIFTY",
          "BTC",
          "ETH",
          "FINNIFTY",
          "MIDCPNIFTY",
          "SENSEX",
          "BANKEX",
        )) btn(key, key == underlying) { selectKey(key) }
    }
    list.row {
      val search = field("Stock or index", w = 1f)
      btn("Find") { selectKey(search.text.toString()) }
    }
    val symbol = underlying
    val date = expiry
    val crypto = symbol == "BTC" || symbol == "ETH"
    list.txt(
      symbol +
        if (crypto) "  ·  Deribit marks in " + symbol + "  ·  USD strikes  ·  View only"
        else "  ·  Upstox  ·  INR",
      14,
      true,
    )
    val url = "/markets/options?underlying=" + Uri.encode(symbol) + "&expiry=" + Uri.encode(date)
    task({ if (crypto) api.cryptoChain(symbol, date) else api.call(url) as J }) { data ->
      val dates = data.optJSONArray("expiries") ?: JSONArray()
      list.chips {
        for (i in 0 until dates.length()) {
          val e = dates.optString(i)
          btn(e, data.str("expiry") == e) {
            expiry = e
            render()
          }
        }
      }
      val contracts = data.opt("contracts").rows().associateBy { it.str("instrumentKey") }
      val strikes = data.opt("chain").rows()
      if (strikes.isEmpty()) {
        list.txt("No strikes available for this expiry.")
        return@task
      }
      val spot = strikes.first().optDouble("underlying_spot_price", 0.0)
      var center =
        if (spot > 0)
          strikes.indices.minByOrNull { abs(strikes[it].optDouble("strike_price") - spot) } ?: 0
        else strikes.size / 2
      val table = card {}
      fun display() {
        table.removeAllViews()
        with(table) {
          row {
            for (s in listOf("Call", "Strike", "Put")) txt(s, 14, true, 1f).gravity = Gravity.CENTER
          }
          fun LinearLayout.contract(side: J?) {
            val item = contracts[side?.str("instrument_key")]
            val text = fmt(side?.optJSONObject("market_data")?.optDouble("ltp") ?: Double.NaN)
            if (item == null) {
              txt(text, 13, false, 1f).gravity = Gravity.CENTER
              return
            }
            btn(text, w = 1f) {
                val id = item.str("id")
                item.optInt("lotSize").takeIf { it > 0 }?.let { lots[id] = it }
                selected = Market(id, item.str("symbol"), "indian-options")
                go("Chart")
              }
              .setPadding(0, 0, 0, 0)
          }
          for (r in strikes.subList(max(0, center - 5), min(strikes.size, center + 6))) row {
            contract(r.optJSONObject("call_options"))
            txt(r.str("strike_price"), 14, true, 1f).gravity = Gravity.CENTER
            contract(r.optJSONObject("put_options"))
          }
          row {
            if (center > 5)
              btn("Lower", w = 1f) {
                center = max(0, center - 10)
                display()
              }
            if (center + 6 < strikes.size)
              btn("Higher", w = 1f) {
                center = min(strikes.lastIndex, center + 10)
                display()
              }
          }
        }
      }
      display()
    }
  }

  private fun watchlists() {
    val current = selected
    list.row {
      val name = field("List name", w = 1f)
      btn("Create", true) {
        val s = name.text.toString().trim()
        if (s.isNotEmpty()) task({ api.call("/watchlists", obj("name" to s)) }) { render() }
        else message("Enter a list name")
      }
    }
    task({ api.call("/watchlists").rows() }) { lists ->
      if (lists.isEmpty()) list.txt("Create a watchlist to save " + current.symbol)
      for (r in lists) {
        val items = r.opt("items").rows()
        list.txt(r.str("name"), 18, true)
        if (items.none { it.str("instrumentId") == current.id })
          list.btn("Add " + current.symbol) {
            val update =
              JSONArray(items)
                .put(
                  obj(
                    "id" to UUID.randomUUID().toString(),
                    "instrumentId" to current.id,
                    "symbol" to current.symbol,
                    "market" to current.kind,
                    "addedAt" to java.time.Instant.now().toString(),
                  )
                )
            task({
              api.call("/watchlists", obj("id" to r.str("id"), "items" to update), "PATCH")
            }) {
              render()
            }
          }
        if (items.isNotEmpty())
          marketRows(
            items.map { Market(it.str("instrumentId"), it.str("symbol"), it.str("market")) }
          )
      }
      extra =
        lists
          .flatMap { it.opt("items").rows() }
          .map { it.str("instrumentId") }
          .filter { it.isNotBlank() }
          .take(40)
          .toSet()
      subscribe()
    }
  }

  private fun journal() {
    list.txt(
      "Record a trade and what you learned. Add entry and exit prices to see the result before fees. Journal entries never place orders."
    )
    card {
      txt("New entry", 17, true)
      val symbol = field("Instrument").apply { setText(selected.symbol) }
      val qty = field("Quantity", true)
      val entry = field("Entry price", true)
      val exit = field("Exit price (optional)", true)
      val notes = field("Notes")
      row {
        for (side in listOf("buy", "sell")) btn("Log " + side, side == "buy", 1f) {
          val a = entry.text.toString().toDoubleOrNull()
          val b = exit.text.toString().toDoubleOrNull()
          val q = qty.text.toString().toDoubleOrNull()
          if (
            symbol.text.isBlank() ||
              a == null ||
              !a.isFinite() ||
              a <= 0 ||
              q == null ||
              !q.isFinite() ||
              q <= 0 ||
              (exit.text.isNotBlank() && (b == null || !b.isFinite() || b < 0))
          ) {
            message("Check symbol, quantity and prices")
            return@btn
          }
          val payload =
            obj(
              "symbol" to symbol.text.toString(),
              "entry_price" to a,
              "exit_price" to (b ?: ""),
              "quantity" to q,
              "side" to side,
              "notes" to notes.text.toString(),
            )
          task({ api.call("/journal", payload) }) { render() }
        }
      }
    }
    task({ api.call("/journal").rows() }) { rows ->
      for (r in rows.take(40)) card {
        txt(
          r.str("symbol") + "  ·  " + r.str("side").uppercase() + " × " + r.str("quantity"),
          17,
          true,
        )
        txt("Entry " + fmt(r.optDouble("entry_price")) + "    P&L " + fmt(r.optDouble("pnl")))
        if (r.str("notes").isNotBlank()) txt(r.str("notes"))
      }
    }
  }

  private var strategyAll = true

  private fun strategies() {
    list.row {
      btn("Trade ideas", w = 1f) { go("Ideas") }
      btn("Results", w = 1f) { go("Backtests") }
    }
    list.txt("Chart strategies", 19, true)
    list.txt(
      "Install a rule, then deploy it to see signals on closed candles. Orders need your approval."
    )
    list.chips {
      btn("All charts", strategyAll) {
        strategyAll = true
        render()
      }
      btn(selected.symbol, !strategyAll) {
        strategyAll = false
        render()
      }
    }
    task({
      val pref = api.call("/account/preferences?kind=chart-rules-v1") as? J
      val catalog = (api.call("/studies") as J).opt("rules").rows()
      (pref?.optJSONObject("payload") ?: J()) to catalog
    }) { (payload, catalog) ->
      val items = payload.opt("items").rows()
      var saving = false
      fun save(next: List<J>, open: Boolean = false) {
        if (saving) return
        saving = true
        val data = J(payload.toString()).put("items", JSONArray(next))
        task(
          {
            api.call(
              "/account/preferences",
              obj("kind" to "chart-rules-v1", "payload" to data),
              "PUT",
            )
          },
          {
            saving = false
            message(it)
          },
        ) {
          if (open) go("Chart") else render()
        }
      }
      fun setup(rule: J, custom: Boolean) {
        val (a, b) =
          when (selected.kind) {
            "crypto" -> 14 to 34
            "forex" -> 12 to 26
            else -> 9 to 21
          }
        fun install(name: String, fast: Int, slow: Int) {
          if (name.isBlank() || name.length > 60 || fast < 2 || slow <= fast || slow > 200) {
            message("Use a name and two increasing periods from 2 to 200.")
            return
          }
          val item =
            obj(
              "id" to UUID.randomUUID().toString(),
              "name" to name,
              "rule" to rule.optInt("rule"),
              "fast" to fast,
              "slow" to slow,
              "hidden" to true,
            )
          if (!strategyAll) item.put("chart", selected.id).put("symbol", selected.symbol)
          save(items + item)
        }
        if (!custom) {
          install(rule.str("name"), a, b)
          return
        }
        val form = box().apply { setPadding(dp(20), dp(12), dp(20), dp(12)) }
        val name = form.field("Name").apply { setText(rule.str("name")) }
        form.txt("Fast period")
        val fast = form.field("Fast", true).apply { setText(a.toString()) }
        form.txt("Slow period")
        val slow = form.field("Slow", true).apply { setText(b.toString()) }
        AlertDialog.Builder(this)
          .setTitle("Custom rule")
          .setView(form)
          .setNegativeButton("Cancel", null)
          .setPositiveButton("Install") { _, _ ->
            install(
              name.text.toString().trim(),
              fast.text.toString().toIntOrNull() ?: 0,
              slow.text.toString().toIntOrNull() ?: 0,
            )
          }
          .show()
      }
      if (items.isNotEmpty()) list.txt("Installed  ·  " + items.size, 17, true)
      for (s in items) card {
        val active = !s.optBoolean("hidden")
        val applies = s.str("chart").isEmpty() || s.str("chart") == selected.id
        txt(s.str("name"), 17, true)
        txt(
          s.str("fast") +
            " / " +
            s.str("slow") +
            "   ·   " +
            s.str("symbol").ifBlank { "All charts" } +
            if (active) "   ·   Deployed" else "   ·   Paused"
        )
        row {
          btn(if (active) "Pause" else "Deploy", !active, 1f) {
            save(
              items.map {
                if (it.str("id") == s.str("id")) J(it.toString()).put("hidden", active) else it
              },
              !active && applies,
            )
          }
          if (applies) btn("Backtest", w = 1f) { studyTest(s) }
          else
            btn("Open chart", w = 1f) {
              val id = s.str("chart")
              selected = watch.find { it.id == id } ?: Market(id, s.str("symbol"), "unknown")
              go("Chart")
            }
          btn("Remove", w = 1f) {
            confirm("Remove rule?", s.str("name")) {
              save(items.filter { it.str("id") != s.str("id") })
            }
          }
        }
      }
      list.txt("Library  ·  " + catalog.size, 18, true)
      for (rule in catalog) card {
        txt(rule.str("name"), 17, true)
        txt(rule.str("detail"))
        row {
          btn("Customize", w = 1f) { setup(rule, true) }
          btn("Install", true, 1f) { setup(rule, false) }
        }
      }
    }
    list.btn("Saved drafts") { go("Drafts") }
  }

  private fun step(m: Market): Double =
    when (m.kind) {
      "indian-futures",
      "indian-options" -> lots[m.id]?.toDouble() ?: Double.NaN
      "crypto",
      "forex" -> .000001
      "indian-equity",
      "indian-index" -> 1.0
      else -> Double.NaN
    }

  private fun currency(m: Market) =
    when {
      m.id.startsWith("upstox:") -> "INR"
      m.kind == "forex" -> m.symbol.take(6).takeLast(3).uppercase()
      m.id.startsWith("coindcx") -> m.id.substringAfterLast('_').substringBefore('-').uppercase()
      else -> ""
    }

  private fun interval() =
    when (tf) {
      60 -> "1h"
      1440 -> "1d"
      else -> tf.toString() + "m"
    }

  private fun studyTest(s: J) {
    val m = selected
    if (!step(m).isFinite()) {
      message("Select a provider contract in Charts first.")
      return
    }
    val f = box().apply { setPadding(dp(18), dp(8), dp(18), dp(18)) }
    val today = java.time.LocalDate.now(java.time.ZoneId.of("Asia/Kolkata"))
    f.txt(m.symbol + " · " + currency(m) + " · " + interval(), 16, true)
    f.txt(
      "Up to 1,200 closed candles. Enter at next open, exit after the chosen bars. Uses one backtest credit. Dates in IST."
    )
    f.txt("From / through")
    val from = f.field("YYYY-MM-DD").apply { setText(today.minusDays(7).toString()) }
    val to = f.field("YYYY-MM-DD").apply { setText(today.toString()) }
    val inputs = mutableMapOf<String, EditText>()
    for ((key, title, value) in
      listOf(
        Triple("capital", "Capital · " + currency(m), "100000"),
        Triple("allocation", "Position allocation (%)", "10"),
        Triple("horizon", "Bars per trade", "5"),
        Triple("fee", "Commission (bps)", "5"),
        Triple("slip", "Slippage (bps)", "3"),
      )) {
      f.txt(title)
      inputs[key] = f.field(title, true).apply { setText(value) }
    }
    val short = f.check("Allow short trades")
    val dlg =
      AlertDialog.Builder(this)
        .setTitle(s.str("name"))
        .setView(ScrollView(this).apply { addView(f) })
        .setNegativeButton("Cancel", null)
        .create()
    val run = f.btn("Run backtest", true) {}
    val error = f.txt("")
    run.setOnClickListener {
      val body =
        obj(
          "id" to s.str("id"),
          "instrument" to m.id,
          "symbol" to m.symbol,
          "currency" to currency(m),
          "tf" to interval(),
          "step" to step(m),
          "short" to short.isChecked,
          "from" to from.text.toString(),
          "to" to to.text.toString(),
        )
      for ((key, input) in inputs) {
        val n = input.text.toString().toDoubleOrNull()
        if (n == null || !n.isFinite()) {
          error.text = "Check " + input.hint
          return@setOnClickListener
        }
        body.put(key, n)
      }
      run.isEnabled = false
      run.text = "Testing…"
      task(
        { api.call("/studies", body) },
        {
          error.text = it
          run.isEnabled = true
          run.text = "Run backtest"
        },
      ) {
        dlg.dismiss()
        go("Backtests")
      }
    }
    dlg.show()
  }

  private fun reports() {
    task({ (api.call("/studies?history=1") as J).opt("reports").rows() }) { rows ->
      if (rows.isEmpty()) list.txt("Install a rule in Strategies to test it on historical candles.")
      for (r in rows) card {
        txt(r.str("name") + "  ·  " + r.str("symbol"), 17, true)
        txt(
          r.str("tf") +
            "   ·   " +
            r.str("candles") +
            " candles   ·   " +
            stamp(r.str("first")) +
            " – " +
            stamp(r.str("last"))
        )
        txt("Net " + fmt(r.optDouble("net")) + " " + r.str("currency"), 20, true)
        txt(
          r.str("total") +
            " trades   ·   " +
            r.str("wins") +
            " wins   ·   " +
            r.str("losses") +
            " losses"
        )
        txt("Drawdown " + fmt(r.optDouble("drawdown")) + "%   ·   Skipped " + r.str("skipped"))
        val detail = box()
        btn("Trade log") {
          if (detail.childCount > 0) {
            detail.removeAllViews()
            return@btn
          }
          detail.txt("Last 40 fills · IST")
          for (t in r.opt("trades").rows().reversed()) {
            detail.divider()
            detail.txt(
              stamp(t.str("entryTime")) +
                "  " +
                t.str("side") +
                " × " +
                fmt(t.optDouble("quantity")),
              14,
              true,
            )
            detail.txt(
              fmt(t.optDouble("entry")) +
                " → " +
                fmt(t.optDouble("exit")) +
                "    P&L " +
                fmt(t.optDouble("pnl"))
            )
          }
        }
        place(detail)
      }
    }
  }

  private fun drafts() {
    list.row {
      btn("Trade ideas", true, 1f) { go("Ideas") }
      btn("Backtests", w = 1f) { go("Backtests") }
    }
    task({ (api.call("/strategies") as J).opt("strategies").rows() }) { rows ->
      for (r in rows) card {
        txt(r.str("name"), 18, true)
        txt(
          r.optJSONArray("symbols")?.join(", ")?.replace("\"", "").orEmpty() +
            "  ·  " +
            r.str("timeframe") +
            "  ·  " +
            r.str("status")
        )
        if (r.str("description").isNotBlank()) txt(r.str("description"))
        btn("Configure backtest") { configureTest(r) }
      }
      card {
        txt("New strategy draft", 18, true)
        var m = watch.firstOrNull { it.id == selected.id } ?: watch.first()
        val pick = btn(m.symbol) {}
        pick.setOnClickListener {
          AlertDialog.Builder(this@MainActivity)
            .setItems(watch.map { it.symbol }.toTypedArray()) { _, i ->
              m = watch[i]
              pick.text = m.symbol
            }
            .show()
        }
        val name = field("Strategy name")
        val notes = field("Entry and exit rules")
        btn("Save draft", true) {
          val title = name.text.toString().trim()
          if (title.length !in 3..100) {
            message("Use 3–100 characters")
            return@btn
          }
          val now = java.time.Instant.now().toString()
          val risk =
            obj(
              "riskPerTradePct" to 1,
              "maxDailyLossPct" to 2,
              "maxOpenPositions" to 1,
              "minRiskReward" to 3,
              "stopLossMode" to "fixed",
              "takeProfitMode" to "fixed",
            )
          val body =
            obj(
              "name" to title,
              "description" to notes.text.toString(),
              "markets" to JSONArray().put(m.kind),
              "symbols" to JSONArray().put(m.symbol),
              "id" to UUID.randomUUID().toString(),
              "ownerId" to "current",
              "timeframe" to "5m",
              "status" to "draft",
              "nodes" to JSONArray(),
              "edges" to JSONArray(),
              "tags" to JSONArray(),
              "risk" to risk,
              "version" to 1,
              "createdAt" to now,
              "updatedAt" to now,
            )
          task({ api.call("/strategies", body) }) { render() }
        }
      }
    }
  }

  private fun configureTest(r: J) {
    val symbol = r.optJSONArray("symbols")?.optString(0).orEmpty()
    val today = java.time.LocalDate.now(java.time.ZoneId.of("Asia/Kolkata"))
    val form = box().apply { setPadding(dp(16), dp(12), dp(16), dp(12)) }
    form.txt(
      symbol +
        "  ·  " +
        r.str("timeframe") +
        "  ·  Educational simulation. Runs the standard rules on historical candles and uses one backtest credit."
    )
    form.txt("From / to")
    val from = form.field("YYYY-MM-DD").apply { setText(today.minusDays(7).toString()) }
    val to = form.field("YYYY-MM-DD").apply { setText(today.toString()) }
    form.txt("Capital / commission bps / slippage bps")
    val capital = form.field("Capital", true).apply { setText("100000") }
    val fee = form.field("Commission", true).apply { setText("5") }
    val slip = form.field("Slippage", true).apply { setText("3") }
    val short =
      CheckBox(this).apply {
        text = "Allow short positions"
        setTextColor(ink)
      }
    form.place(short)
    val dialog =
      AlertDialog.Builder(this)
        .setTitle("Backtest")
        .setView(ScrollView(this).apply { addView(form) })
        .setNegativeButton("Cancel", null)
        .create()
    form.btn("Run backtest", true) {
      val body =
        runCatching {
            val a = java.time.LocalDate.parse(from.text)
            val b = java.time.LocalDate.parse(to.text)
            require(a < b && b <= today)
            val options =
              obj(
                "initialCapital" to capital.text.toString().toDouble(),
                "commissionBps" to fee.text.toString().toDouble(),
                "slippageBps" to slip.text.toString().toDouble(),
                "latencyMs" to 0,
                "allowShort" to short.isChecked,
                "maxPositionPct" to 10,
              )
            obj(
              "strategyId" to r.str("id"),
              "strategyVersion" to r.optInt("version"),
              "market" to r.optJSONArray("markets")?.optString(0),
              "symbol" to symbol,
              "timeframe" to r.str("timeframe"),
              "startDate" to a.toString(),
              "endDate" to b.toString(),
              "assumptions" to options,
            )
          }
          .getOrNull()
      if (body == null) {
        message("Check dates and amounts")
        return@btn
      }
      dialog.dismiss()
      task({ api.call("/backtests", body) }) { go("Backtests") }
    }
    dialog.show()
  }

  private fun backtests() {
    reports()
    list.btn("Choose strategy", true) { go("Strategies") }
    task({ (api.call("/backtests") as J).opt("backtests").rows() }) { rows ->
      if (rows.isEmpty()) list.txt("No completed simulations")
      for (row in rows) card {
        val req = row.optJSONObject("request") ?: row
        val m = row.optJSONObject("metrics") ?: row
        txt(req.str("symbol") + "  ·  " + req.str("timeframe"), 17, true)
        txt("Net P&L  " + fmt(m.optDouble("netProfit")), 20, true)
        txt(
          m.str("totalTrades") + " trades    Drawdown " + fmt(m.optDouble("maxDrawdownPct")) + "%"
        )
      }
    }
  }
}
