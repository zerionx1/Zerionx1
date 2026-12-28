package com.zerionx1.terminal

import java.time.LocalDate
import java.time.ZoneOffset
import java.time.format.DateTimeFormatterBuilder
import java.util.Locale
import okhttp3.Request
import org.json.JSONArray

// Isolated public request. Never forward Zerion cookies to a market data provider.
fun Api.cryptoChain(base: String, expiry: String): J {
  require(base == "BTC" || base == "ETH")
  val req =
    Request.Builder()
      .url(
        "https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=$base&kind=option"
      )
      .build()
  val rows =
    client.newCall(req).execute().use {
      if (!it.isSuccessful) throw Failure("Deribit option data is unavailable.")
      J(it.body!!.string()).opt("result").rows()
    }
  val formatter =
    DateTimeFormatterBuilder().parseCaseInsensitive().appendPattern("dMMMyy").toFormatter(Locale.US)
  val today = LocalDate.now(ZoneOffset.UTC)
  val days = sortedMapOf<String, MutableMap<Double, J>>()
  for (r in rows) {
    val parts = r.str("instrument_name").split("-")
    if (parts.size != 4 || parts[0] != base || parts[3] !in listOf("C", "P")) continue
    val date = runCatching { LocalDate.parse(parts[1], formatter) }.getOrNull() ?: continue
    if (date < today) continue
    val strike = parts[2].replace('d', '.').toDoubleOrNull() ?: continue
    val premium = r.optDouble("mark_price")
    if (!premium.isFinite() || premium < 0) continue
    val row =
      days
        .getOrPut(date.toString()) { sortedMapOf() }
        .getOrPut(strike) {
          obj("strike_price" to strike, "underlying_spot_price" to r.opt("underlying_price"))
        }
    row.put(
      if (parts[3] == "C") "call_options" else "put_options",
      obj("market_data" to obj("ltp" to premium)),
    )
  }
  val active = expiry.takeIf { it in days } ?: days.keys.firstOrNull().orEmpty()
  return obj(
    "expiries" to JSONArray(days.keys.toList()),
    "expiry" to active,
    "chain" to JSONArray(days[active]?.values?.toList() ?: emptyList<J>()),
  )
}
