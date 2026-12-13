const DEFAULT_SCAN_INTERVAL_MS = 30_000;
const MIN_SCAN_INTERVAL_MS = 30_000;
const DEFAULT_SETTLEMENT_INTERVAL_MS = 5_000;
const MIN_SETTLEMENT_INTERVAL_MS = 2_000;
let strategyTimer: ReturnType<typeof setInterval> | null = null;
let strategyRunning=false;
let scanTimer: ReturnType<typeof setInterval> | null = null;
let settlementTimer: ReturnType<typeof setInterval> | null = null;
let scanRunning = false;
let settlementRunning = false;

function bounded(value: unknown, fallback: number, min: number, max: number) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

async function callInternal(path: string, timeoutMs: number) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "");
  const secret = process.env.CRON_SECRET?.trim();
  if (!appUrl || !secret) return false;
  const response = await fetch(`${appUrl}${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${secret}` },
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  }).catch(() => null);
  return Boolean(response?.ok);
}

async function scanTick() {
  if (scanRunning) return;
  scanRunning = true;
  try {
    const timeout = bounded(process.env.ZERION_SCAN_REQUEST_TIMEOUT_MS, 55_000, 10_000, 120_000);
    await callInternal("/api/automation/market-scan", timeout);
  } finally {
    scanRunning = false;
  }
}

async function settlementTick() {
  if (settlementRunning) return;
  settlementRunning = true;
  try {
    const timeout = bounded(process.env.ZERION_PAPER_SETTLEMENT_TIMEOUT_MS, 8_000, 3_000, 20_000);
    await callInternal("/api/automation/paper-settlement", timeout);
  } finally {
    settlementRunning = false;
  }
}

async function strategyTick(){
 if(strategyRunning)return;
 strategyRunning=true;
 try{await callInternal("/api/automation/strategy-signals",55000);}finally{strategyRunning=false;}
}
export function startBackgroundAiLoop() {
 if(!strategyTimer){
  void strategyTick();
  strategyTimer=setInterval(()=>void strategyTick(),60000);
 }
  if (!scanTimer) {
    const scanInterval = bounded(
      process.env.ZERION_SCAN_INTERVAL_MS ?? process.env.ZERION_AI_SCAN_INTERVAL_MS,
      DEFAULT_SCAN_INTERVAL_MS,
      MIN_SCAN_INTERVAL_MS,
      10 * 60_000,
    );
    void scanTick();
    scanTimer = setInterval(() => void scanTick(), scanInterval);
  }
  if (!settlementTimer) {
    const settlementInterval = bounded(
      process.env.ZERION_PAPER_SETTLEMENT_INTERVAL_MS,
      DEFAULT_SETTLEMENT_INTERVAL_MS,
      MIN_SETTLEMENT_INTERVAL_MS,
      30_000,
    );
    void settlementTick();
    settlementTimer = setInterval(() => void settlementTick(), settlementInterval);
  }
}

export function stopBackgroundAiLoop() {
  if (strategyTimer) clearInterval(strategyTimer);
  strategyTimer=null;
  if (scanTimer) clearInterval(scanTimer);
  if (settlementTimer) clearInterval(settlementTimer);
  scanTimer = null;
  settlementTimer = null;
}
