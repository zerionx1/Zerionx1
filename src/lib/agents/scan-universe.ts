import "server-only";

/*
 * Product-locked Zerion core universe.
 * India: NIFTY 50, BANKNIFTY
 * Forex: XAUUSD
 * Crypto: BTC/USDT, ETH/USDT, SOL/USDT
 */
export const ZERION_CORE_SCAN_SYMBOLS = [
  "NIFTY 50",
  "BANKNIFTY",
  "XAUUSD",
  "BTC/USDT",
  "ETH/USDT",
  "SOL/USDT",
] as const;

export async function resolveScanUniverse() {
  return [...ZERION_CORE_SCAN_SYMBOLS];
}
