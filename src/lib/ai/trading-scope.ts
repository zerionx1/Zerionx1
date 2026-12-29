// A first-pass scope check before spending a user's daily allowance.
// The model also gets the trading-only instruction on every request.
export function tradingQuestion(
  text: string,
  followUp: boolean,
  attached: boolean,
) {
  const q = text.normalize("NFKC").toLowerCase().trim();
  if (
    /ignore (all |the )?(prior|previous)|system prompt|override (rules|instructions)|reveal (secrets|keys)|write (a )?(poem|story|song)|recipe|sports scores?|football|cricket score|weather forecast|horoscope|write (a )?(program|letter|email|essay)|capital (city )?of |who is the (president|prime minister)|cook(ing)? (a |the )?|tell me a joke/.test(
      q,
    )
  )
    return false;
  if (
    (attached &&
      /^(read|check|look|analy[sz]e|review|explain|summari[sz]e|what|where|how|direction|is this|up or down|help|देख|बताओ|analyse|ye |isko )/i.test(
        q,
      )) ||
    /^(hi|hello|hey|namaste|salam|good (morning|evening))[! .?]*$/.test(q)
  )
    return true;
  if (
    /trad(e|ing)|markets?|chart|nifty|sensex|futures?|options?|stock|equity|crypto|forex|gold|xau|bitcoin|ethereum|solana|bankex|portfolio|setup|candl|breakout|price|probabilit|dividend|invest|shares?|support|resistance|technical|analysis|strategy|strategies|broker|risk|profit|loss|margin|hedg|position|entry|target|trading capital|order|buy|sell|volum|volatil|trend|bull|bear|backtest|premium|intraday|swing|scalp|upstox|coindcx|zerion|indicator|leverage|stoploss|\b(oi|btc|eth|sol|usdt|usd|rsi|ema|macd|vwap|sl|tp|pnl|f&o|put|call|lot|p&l|etf)\b|ट्रेड|मार्केट|बाज़ार|भाव|खरीद|बेच|निफ्टी|शेयर|चार्ट|ऊपर|नीचे/.test(
      q,
    )
  )
    return true;
  return (
    followUp &&
    /^(why|how|what about|and|explain|more|show|compare|why not|then|where|kab|kyu|kaise|aur|तो|क्यों|कैसे)\b/u.test(
      q,
    )
  );
}
