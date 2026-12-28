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
  private val api by lazy { Api(applicationContext) }
  private val ui = Handler(Looper.getMainLooper())
  private val updates = mutableListOf<() -> Unit>()
  private val feed by lazy {
    Feed(api) { id, q ->
      if (id == selected.id) chart?.tick(q)
      if (!pending) {
        pending = true
        window.decorView.postOnAnimation {
          pending = false
          updates.toList().forEach { it() }
        }
      }
    }
  }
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
    if (
      childCount > 0 && !(this === list && childCount == 1 && getChildAt(0).visibility == View.GONE)
    ) {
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
              if (e is Failure && e.status == 401 && e.code != "BROKER_AUTH_FAILED" && signed) {
                signed = false
                feed.stop()
                render()
              }
              error((e as? Failure)?.reason ?: "Connection unavailable. Try again.")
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
        "com.zerionx1.notifications" -> "Alerts"
        else -> "Home"
      }
    val code =
      i.data
        ?.takeIf { it.scheme == "com.zerionx1.terminal" && it.host == "auth" }
        ?.getQueryParameter("code")
    if (signed) {
      render()
      return
    }
    render()
    if (code != null || api.hasSession())
      task({ api.login(code) }) {
        signed = true
        render()
      }
  }

  override fun onStop() {
    super.onStop()
    feed.stop()
  }

  override fun onStart() {
    super.onStart()
    if (signed) subscribe()
  }

  override fun onDestroy() {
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
      "History" to "Order history",
      "Account" to "My account",
    )

  private fun title(p: String) = titles[p] ?: p

  private fun back() {
    if (expanded) {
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
      tile("Zerion AI", "AI chat")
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
          txt(m.symbol, 15, true, 1f)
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
    if (signed && !isDestroyed) feed.start(watch.map { it.id }.toSet() + selected.id + extra)
  }

  private fun render() {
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
    if (!expanded) root.addView(header())
    val scroll =
      ScrollView(this).apply {
        clipChildren = true
        clipToPadding = true
      }
    list =
      box().apply {
        gravity = Gravity.TOP
        setPadding(dp(14), dp(12), dp(14), dp(26))
      }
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
    if (!signed) {
      card {
        txt("Your trading desk", 24, true)
        txt("Sign in with your Zerion account.")
        val email = field("Email")
        val pass = field("Password", secret = true)
        chips {
          for (s in listOf("terms", "privacy", "risk-disclosure")) btn(s) {
            open(origin + "/legal/" + s)
          }
        }
        val consent =
          CheckBox(this@MainActivity).apply {
            text = "I am 18+ and accept the terms, privacy policy and risk disclosure."
            setTextColor(ink)
            buttonTintList = android.content.res.ColorStateList.valueOf(wine)
          }
        place(consent)
        btn("Sign in", true) {
          if (!consent.isChecked) message("Please confirm consent first.")
          else {
            val e = email.text.toString().trim()
            val p = pass.text.toString()
            task({ api.login(null, e, p) }) {
              signed = true
              render()
            }
          }
        }
        btn("Continue with Google") {
          if (consent.isChecked) task({ api.authorize() }) { open(it) }
          else message("Please confirm consent first.")
        }
      }
      return
    }
    subscribe()
    if (page != "Home" && !expanded)
      list.row {
        icon("Back") { back() }
        txt(title(page), 21, true, 1f)
        if (page == "Chart") icon("Watchlist") { go("Watchlist") } else icon("Refresh") { render() }
      }
    when (page) {
      "Home" -> home()
      "Markets" -> {
        marketRows(watch)
        list.btn("Open watchlist") { go("Watchlist") }
      }
      "Options" -> options()
      "Account" -> account()
      "Journal" -> journal()
      "Watchlist" -> watchlists()
      "Strategies" -> strategies()
      "Backtests" -> backtests()
      "Chart" -> terminal()
      "P&L" -> positions(false)
      "Ideas" -> ideas()
      "Alerts" -> alerts()
      "Risk" -> risk()
      "Zerion AI" -> ai()
      "Brokers" -> brokers()
      "History" -> history()
    }
    val v = rev
    fun clock() {
      if (v != rev) return
      updates.toList().forEach { it() }
      ui.postDelayed({ clock() }, 1000)
    }
    clock()
    fun inbox() {
      if (v != rev) return
      pollAlerts(v)
      ui.postDelayed({ inbox() }, 20000)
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
      btn("Search", true) {
        val text = term.text.toString().trim()
        task({ api.call("/markets/search?q=" + Uri.encode(text)).rows() }) { rows ->
          search.visibility = View.VISIBLE
          search.removeAllViews()
          if (rows.isEmpty()) search.txt("No matching instrument")
          rows.take(10).forEach { r ->
            search.btn(r.str("symbol") + " · " + r.str("market")) {
              selected = Market(r.str("id"), r.str("symbol"), r.str("market"))
              render()
            }
          }
        }
      }
    }
    list.place(search)
    val m = selected
    plotCard(false)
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
      lots[m.id]?.let { txt("One lot = $it units") }
      val qty = field(if (mode == "live" && m.kind == "forex") "Lots" else "Quantity", true)
      val stop = field(if (mode == "live") "Stop loss" else "Stop loss (optional)", true)
      val target = field(if (mode == "live") "Target" else "Target (optional)", true)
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
          val lot = lots[m.id]
          if (lot != null && order.optDouble("quantity") % lot != 0.0) {
            message("Enter quantity in multiples of $lot")
            return@btn
          }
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
      details + if (mode == "live") "\nReal money. Check protection at the broker." else "",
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
                go("P&L")
                message(it.optString("message", "Request submitted. Check positions."))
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

  private fun plotCard(preview: Boolean) {
    val m = selected
    card {
      row {
        txt(m.symbol, 16, true, 1f)
        price(m)
        icon(if (expanded) "Close" else "Full") {
          if (preview) {
            go("Chart")
          } else {
            expanded = !expanded
            render()
          }
        }
      }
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
      val plot = Candles(this@MainActivity, tf)
      chart = plot
      feed.ticks[m.id]?.takeIf { it.fresh() }?.let { plot.tick(it) }
      val height =
        if (preview) 210
        else if (expanded) max(300, resources.configuration.screenHeightDp - 194)
        else (resources.configuration.screenHeightDp - 432).coerceIn(230, 345)
      addView(plot, LinearLayout.LayoutParams(-1, dp(height)).apply { topMargin = dp(12) })
      val interval =
        when (tf) {
          60 -> "1h"
          1440 -> "1d"
          else -> tf.toString() + "m"
        }
      task(
        {
          (api.call("/markets/" + Uri.encode(m.id) + "/candles?timeframe=" + interval) as J)
            .opt("candles")
            .rows()
        },
        {
          plot.unavailable()
          txt(it)
        },
      ) { rows ->
        if (rows.isEmpty()) plot.unavailable() else plot.history(rows)
      }
      if (preview) btn("Open chart & order", true) { go("Chart") }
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
      if (!compact)
        for (r in rows) card {
          val rate = r.optDouble("paperRate", 1.0)
          txt(r.str("symbol") + "   × " + r.str("quantity"), 17, true)
          val p = txt("", 22, true)
          val quotes = txt("")
          watchValue {
            p.text = "₹" + fmt(profit(r))
            quotes.text =
              "Entry " + fmt(r.optDouble("averagePrice") / rate) + "    Mark " + fmt(mark(r) / rate)
          }
          txt(
            "SL " +
              fmt(r.optDouble("stopLoss") / rate) +
              "   Target " +
              fmt(r.optDouble("targetPrice") / rate)
          )
          btn("Exit paper position", true) {
            confirm("Close " + r.str("symbol") + "?", r.str("quantity") + " units at market") {
              submit("/paper/positions/close", obj("positionId" to r.str("id")))
            }
          }
        }
    }
  }

  private fun positions(compact: Boolean) {
    if (compact)
      list.row {
        txt("Overview", 23, true, 1f)
        icon("Refresh") { render() }
        icon("Account") { go("Account") }
      }
    if (mode == "paper") {
      portfolio(compact)
    } else
      for (broker in listOf("upstox", "coindcx", "exness-mt5")) {
        val status = card {
          row {
            txt(broker.uppercase(), 16, true, 1f)
            btn("Manage") { go("Brokers") }
          }
        }
        task({ api.call("/live/account?broker=" + broker) as J }, { status.txt(it) }) { data ->
          val mt = broker == "exness-mt5"
          val coin = broker == "coindcx"
          if (mt && data.str("environment") != "real") {
            status.txt("Real MT5 account required")
            return@task
          }
          val rows = data.opt(if (coin) "futuresPositions" else "positions").rows()
          if (mt)
            data.optJSONObject("account")?.let { a ->
              status.txt(
                "Equity  " + fmt(a.optDouble("equity")) + " " + a.str("currency"),
                18,
                true,
              )
            }
          data.optJSONObject("funds")?.optJSONObject("data")?.optJSONObject("equity")?.let { funds
            ->
            status.txt("Available  ₹" + fmt(funds.optDouble("available_margin")), 18, true)
          }
          var count = 0
          for (r in rows) {
            val qty = r.optDouble(if (mt) "volume" else if (coin) "active_pos" else "quantity", 0.0)
            if (qty == 0.0 || !qty.isFinite()) continue
            count++
            val name =
              listOf("trading_symbol", "tradingsymbol", "pair", "symbol")
                .map { r.str(it) }
                .firstOrNull { it.isNotEmpty() } ?: continue
            val key = r.str("instrument_token")
            val wire =
              if (mt) "forex:" + name else if (coin) "coindcx-futures:" + name else "upstox:" + key
            extra = extra + wire
            val entry =
              r.optDouble(if (mt) "price_open" else if (coin) "avg_price" else "average_price")
            val result = r.optDouble(if (mt) "profit" else if (coin) "unrealized_pnl" else "pnl")
            val exit = obj("broker" to broker)
            if (mt) exit.put("ticket", r.optLong("ticket")).put("volume", abs(qty))
            else if (coin) exit.put("positionId", r.str("id"))
            else
              exit.put("instrumentToken", key).put("quantity", qty).put("product", r.str("product"))
            if (!compact)
              card {
                txt(name + " × " + qty, 17, true)
                txt("Entry " + fmt(entry))
                val value = txt("", 19, true)
                watchValue {
                  val tick = feed.ticks[wire]?.takeIf { it.fresh() }
                  value.text =
                    if (tick != null && !mt && !coin) "Est. P&L " + fmt((tick.price - entry) * qty)
                    else "Broker P&L " + fmt(result)
                }
                if (!compact)
                  btn("Exit real position", true) {
                    confirm("Real exit · " + broker, name + " × " + qty) {
                      submit("/live/positions/exit", exit)
                    }
                  }
              }
          }
          subscribe()
          status.txt(count.toString() + " open positions")
          if (compact) status.btn("View positions") { go("P&L") }
          if (coin)
            data
              .opt("balances")
              .rows()
              .filter { it.optDouble("balance", 0.0) > 0 }
              .forEach { status.txt(it.str("currency") + "  " + it.str("balance")) }
        }
      }
    if (!compact)
      list.row {
        btn("New order", true, 1f) { go("Chart") }
        btn("Order history", w = 1f) { go("History") }
      }
  }

  private fun history() {
    task({
      if (mode == "paper") api.call("/paper/orders").rows()
      else
        (api.call("/live/activity") as J).opt("proposals").rows().filter {
          it.str("mode") == "live"
        }
    }) { rows ->
      if (rows.isEmpty()) list.txt("No orders")
      for (r in rows.take(50)) card {
        txt(r.str("symbol") + " · " + r.str("status"), 17, true)
        val b = r.optJSONObject("order_payload") ?: r
        txt(b.str("side").uppercase() + " × " + b.str("quantity") + "  " + r.str("broker_key"))
      }
    }
  }

  private fun risk() {
    task({ api.call("/risk/controls?mode=" + mode) as J }) { r ->
      card {
        txt(label + " limits", 19, true)
        val inputs = linkedMapOf<String, EditText>()
        for ((k, t) in
          listOf(
            "dailyMaxLoss" to "Daily loss limit",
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
        btn("Save limits", true) {
          val body =
            J(r.toString())
              .put("mode", mode)
              .put("stopAfterDailyLoss", enabled.isChecked)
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

  private fun brokers() {
    task({ (api.call("/brokers") as J).opt("connections").rows() }) { rows ->
      for (b in listOf("upstox", "coindcx", "exness-mt5")) card {
        val existing = rows.find { it.str("broker_key") == b }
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
          txt(existing?.str("status") ?: "Disconnected", 13, true).setTextColor(wine)
        }
        divider()
        if (b == "upstox")
          btn("Authorize Upstox", true) {
            task({ api.call("/brokers", obj("brokerKey" to "upstox")) as J }) { resp ->
              val url = Uri.parse(resp.str("authorizationUrl"))
              if (url.scheme == "https" && url.host == "api.upstox.com") open(url.toString())
              else message("Authorization unavailable")
            }
          }
        else {
          val mt = b == "exness-mt5"
          if (!mt) {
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
            btn("Verify saved account") {
              task({
                if (mt) api.call("/brokers/mt5-verify", J())
                else api.call("/brokers", obj("brokerKey" to b, "reuseSaved" to true))
              }) {
                render()
              }
            }
          val id = field(if (mt) "Login" else "API key")
          val secret = field(if (mt) "Trading password" else "API secret", secret = true)
          val server = if (mt) field("Exact MT5 server") else null
          val real =
            CheckBox(this@MainActivity).apply {
              text = "Real MT5 account"
              setTextColor(ink)
              buttonTintList = android.content.res.ColorStateList.valueOf(wine)
            }
          if (mt) place(real)
          btn("Verify connection", true) {
            val payload =
              obj(
                "brokerKey" to b,
                (if (mt) "mt5Login" else "apiKey") to id.text.toString().trim(),
                (if (mt) "mt5Password" else "apiSecret") to secret.text.toString(),
                "mt5Server" to server?.text?.toString(),
                "mt5Environment" to if (real.isChecked) "real" else "demo",
              )
            secret.text.clear()
            task({ api.call("/brokers", payload) }) { render() }
          }
        }
      }
    }
  }

  private fun pollAlerts(v: Int) {
    if (v != rev || !signed || !hasWindowFocus()) return
    task({ (api.call("/notifications/inbox") as J).opt("notifications").rows() }, {}) { rows ->
      val seen = getSharedPreferences("seen", 0)
      rows.take(10).forEach { r ->
        val id = r.str("id")
        if (id.isNotBlank() && r.str("read_at").isBlank() && !seen.getBoolean(id, false)) {
          seen.edit().putBoolean(id, true).apply()
          val age =
            runCatching {
                System.currentTimeMillis() -
                  java.time.Instant.parse(r.str("created_at")).toEpochMilli()
              }
              .getOrDefault(Long.MAX_VALUE)
          if (
            age in 0..120000 &&
              (Build.VERSION.SDK_INT < 33 ||
                checkSelfPermission("android.permission.POST_NOTIFICATIONS") == 0)
          ) {
            val nm = getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(
              NotificationChannel("trades", "Trading alerts", NotificationManager.IMPORTANCE_HIGH)
            )
            val tap =
              PendingIntent.getActivity(
                this,
                0,
                Intent(this, MainActivity::class.java).setAction("com.zerionx1.notifications"),
                PendingIntent.FLAG_IMMUTABLE,
              )
            nm.notify(
              id.hashCode(),
              Notification.Builder(this, "trades")
                .setSmallIcon(applicationInfo.icon)
                .setContentTitle(r.str("title"))
                .setContentText("Open Zerion to review")
                .setContentIntent(tap)
                .setAutoCancel(true)
                .build(),
            )
          }
        }
      }
    }
  }

  private fun alerts() {
    if (
      Build.VERSION.SDK_INT >= 33 &&
        checkSelfPermission("android.permission.POST_NOTIFICATIONS") != 0
    )
      list.btn("Enable device alerts") {
        requestPermissions(arrayOf("android.permission.POST_NOTIFICATIONS"), 1)
      }
    list.txt("Alerts refresh while Zerion is open.")
    list.row {
      btn("Trade ideas", true, 1f) { go("Ideas") }
      btn("Mark all read", w = 1f) {
        task({ api.call("/notifications/inbox", obj("all" to true), "PATCH") }) { render() }
      }
    }
    task({ (api.call("/notifications/inbox") as J).opt("notifications").rows() }) { rows ->
      if (rows.isEmpty()) list.txt("No recent alerts")
      rows.take(30).forEach { r ->
        card {
          txt(r.str("title"), 16, true)
          txt(r.str("body"))
          if (r.str("read_at").isBlank())
            btn("Mark read") {
              task({ api.call("/notifications/inbox", obj("id" to r.str("id")), "PATCH") }) {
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
    task({ (api.call("/agents/opportunities?mode=" + mode) as J).opt("opportunities").rows() }) {
      rows ->
      val prefs = getSharedPreferences("declined", 0)
      var n = 0
      for (r in rows) {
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
          val q = field("Quantity", true)
          r.optJSONObject("sizing")?.let { s ->
            q.setText(s.str("quantity"))
            txt("Estimated loss ₹" + fmt(s.optDouble("riskInr")) + " before fees")
          }
          if (
            mode == "live" &&
              (p.str("instrumentId").contains("NSE_INDEX") ||
                p.str("instrumentId").startsWith("coindcx:"))
          )
            txt("Choose a tradable contract in Chart")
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
      if (n == 0) list.txt("No active setup meets the entry rules.")
    }
  }

  private fun ai() {
    card {
      val input = field("Ask about a chart or market").apply { setText(prompt) }
      btn(if (image == null) "Attach chart" else "Replace attached chart") {
        prompt = input.text.toString()
        startActivityForResult(Intent(Intent.ACTION_GET_CONTENT).setType("image/*"), 17)
      }
      val answer = txt("")
      btn("Analyze", true) {
        prompt =
          input.text.toString().ifBlank { "Analyze this chart. Give entry, stop and target." }
        if (
          image == null &&
            Regex("execute|place.*trade|trade karo|trade lo", RegexOption.IGNORE_CASE)
              .containsMatchIn(prompt)
        ) {
          scan()
          return@btn
        }
        val data = obj("message" to prompt, "image" to image)
        answer.text = "Analyzing…"
        task({ api.call("/ai/chat", data) as J }, { answer.text = it }) {
          answer.text = it.optJSONObject("result")?.str("message")?.replace("**", "")
        }
      }
      btn("Review qualified trades") { go("Ideas") }
    }
  }

  @Deprecated("Android image picker")
  override fun onActivityResult(request: Int, result: Int, data: Intent?) {
    super.onActivityResult(request, result, data)
    val uri = data?.data ?: return
    if (request != 17 || result != RESULT_OK || uri.scheme != "content") return
    task({
      val opt = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      contentResolver.openInputStream(uri)!!.use { BitmapFactory.decodeStream(it, null, opt) }
      while (max(opt.outHeight, opt.outWidth) / opt.inSampleSize.coerceAtLeast(1) > 1800) opt
        .inSampleSize = opt.inSampleSize.coerceAtLeast(1) * 2
      opt.inJustDecodeBounds = false
      val bmp =
        contentResolver.openInputStream(uri)!!.use { BitmapFactory.decodeStream(it, null, opt) }!!
      val out = java.io.ByteArrayOutputStream()
      bmp.compress(Bitmap.CompressFormat.JPEG, 84, out)
      bmp.recycle()
      android.util.Base64.encodeToString(out.toByteArray(), android.util.Base64.NO_WRAP)
    }) {
      image = it
      render()
    }
  }

  private fun account() {
    task({ api.call("/profile") as J }) { r ->
      card {
        txt("Profile", 18, true)
        val name = field("Full name").apply { setText(r.str("full_name")) }
        val zone =
          field("Time zone").apply { setText(r.str("timezone").ifBlank { "Asia/Kolkata" }) }
        txt("Base currency  ·  " + r.str("base_currency").ifBlank { "INR" })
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
    list.btn("Sign out") {
      confirm("Sign out?", "Your positions will remain open.") {
        signed = false
        mode = "paper"
        feed.stop()
        feed.ticks.clear()
        api.clear()
        image = null
        prompt = ""
        selected = watch.first()
        masked = false
        go("Home")
      }
    }
  }

  private var underlying = "NIFTY 50"
  private var expiry = ""
  private val lots = mutableMapOf<String, Int>()

  private fun options() {
    list.row {
      for (key in listOf("NIFTY 50", "BANKNIFTY")) btn(key, key == underlying, 1f) {
        underlying = key
        expiry = ""
        render()
      }
    }
    val url =
      "/markets/options?underlying=" + Uri.encode(underlying) + "&expiry=" + Uri.encode(expiry)
    task({ api.call(url) as J }) { data ->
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

  private fun strategies() {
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
