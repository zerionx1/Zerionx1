// A scheduler only. MT5 credentials and order access stay off this Worker.
export default {
 async scheduled(event, env) {
  if (!env.SCAN_TOKEN) throw Error("Missing scan binding");
  const base="https://zerionx1.vercel.app/api/";
  if (event.scheduledTime % 300000 < 60000) {
   try {
    const health=await fetch(base+"brokers/mt5-health",{redirect:"error",signal:AbortSignal.timeout(12000)});
    if (!health.ok || !(await health.json()).data?.ready) console.warn("MT5 worker unavailable");
   } catch {console.warn("MT5 probe timed out")}
  }
  const result=await fetch(base+"automation/market-scan",{
   method:"POST",redirect:"error",signal:AbortSignal.timeout(42000),
   headers:{authorization:"Bearer "+env.SCAN_TOKEN}
  });
  if (!result.ok) throw Error("Market scan HTTP "+result.status);
  const {data}=await result.json();
  console.log("Scan complete",data.scannedSymbols,data.quotesReceived,data.persistedCount);
 }
};
