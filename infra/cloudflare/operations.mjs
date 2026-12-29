// Scheduled only. No access to the database, order APIs or decryption key.
const base = "https://zerionx1.vercel.app/api/automation/operations?job=";
async function call(env, job, body) {
  const response = await fetch(base + job, {
    method: "POST",
    headers: {
      authorization: "Bearer " + env.OPS_TOKEN,
      "Content-Type": "application/json",
    },
    redirect: "error",
    signal: AbortSignal.timeout(22000),
    body,
  });
  if (!response.ok) throw Error(job + " failed " + response.status);
  return response.json();
}
async function archive(env, time) {
  const hour = Math.floor(time / 3600000);
  const key = "workspace/" + hour;
  const current = await env.STORE.get(key);
  if (!current) {
    const item = await call(env, "archive");
    if (
      item.version !== 1 ||
      !item.tag ||
      !item.iv ||
      !item.body ||
      Math.abs(Date.parse(item.at) - time) > 600000
    )
      throw Error("Invalid snapshot");
    await env.STORE.put(key, JSON.stringify(item), {
      expirationTtl: 35 * 86400,
    });
    return;
  }
  // Read the persisted ciphertext in a subsequent run and verify without restoring over any accounts.
  if (await env.STORE.get("verified/" + hour)) return;
  const check = await call(env, "verify", current);
  if (check.verified !== true || check.at !== JSON.parse(current).at)
    throw Error("Restore check failed");
  await env.STORE.put("verified/" + hour, JSON.stringify(check), {
    expirationTtl: 35 * 86400,
  });
}
async function traces(env, time) {
  const batch = await call(env, "trace");
  const spans = batch.resourceSpans[0].scopeSpans[0].spans;
  if (!Array.isArray(spans) || spans.length > 180)
    throw Error("Invalid trace batch");
  if (spans.length)
    await env.STORE.put(
      "traces/" + Math.floor(time / 300000),
      JSON.stringify(batch),
      { expirationTtl: 86400 },
    );
}
const operations = {
  async scheduled(event, env) {
    if (!env.OPS_TOKEN || !env.STORE) throw Error("Missing operations binding");
    const results = await Promise.allSettled([
      archive(env, event.scheduledTime),
      traces(env, event.scheduledTime),
    ]);
    for (const result of results)
      if (result.status === "rejected") throw result.reason;
  },
};
export default operations;
