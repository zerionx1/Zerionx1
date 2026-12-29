import { existsSync } from "node:fs";
// Exercise compiled HTTP handlers in two isolated processes before deploying.
// No inherited service credentials and no remote requests or order submissions.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const engines = [];
const times = [];
async function start() {
  const sock = createServer().listen(0, "127.0.0.1");
  await once(sock, "listening");
  const port = sock.address().port;
  await new Promise((resolve) => sock.close(resolve));
  const child = spawn(
    process.execPath,
    existsSync(".next/standalone/server.js")
      ? [".next/standalone/server.js"]
      : [
          "node_modules/next/dist/bin/next",
          "start",
          "-H",
          "127.0.0.1",
          "-p",
          String(port),
        ],
    {
      env: {
        PATH: process.env.PATH,
        PORT: String(port),
        HOSTNAME: "127.0.0.1",
        NODE_ENV: "production",
        NEXT_TELEMETRY_DISABLED: "1",
      },
      stdio: ["ignore", "ignore", "inherit"],
    },
  );
  const origin = "http://127.0.0.1:" + port;
  engines.push({ child, origin });
  for (let n = 0; n < 100; n++) {
    if (child.exitCode !== null) throw Error("Candidate exited");
    if (
      await fetch(origin + "/api/health/live", {
        signal: AbortSignal.timeout(1500),
      })
        .then((r) => r.ok)
        .catch(() => false)
    )
      return;
    await delay(100);
  }
  throw Error("Candidate startup timeout");
}
async function probe(origin) {
  const start = performance.now();
  const r = await fetch(origin + "/api/health/live", {
    signal: AbortSignal.timeout(4000),
  });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).status, "alive");
  times.push(performance.now() - start);
}
async function burst(count, pool) {
  await Promise.all(
    Array.from({ length: 16 }, async (_, k) => {
      for (let i = 0; i < count; i++)
        await probe(pool[(i + k) % pool.length].origin);
    }),
  );
}
try {
  const meta = JSON.parse(
    await readFile("scripts/android-release.json", "utf8"),
  );
  const apk = await readFile("public/downloads/" + meta.filename);
  assert.equal(createHash("sha256").update(apk).digest("hex"), meta.sha256);
  await start();
  await start();
  for (const { origin } of engines) {
    for (const path of ["operations?job=archive", "market-scan"]) {
      const r = await fetch(origin + "/api/automation/" + path, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      assert.equal(r.status, 401, "automation must reject anonymous requests");
    }
    const gate = await fetch(origin + "/api/health/ready", {
      signal: AbortSignal.timeout(6000),
    });
    assert.equal(gate.status, 503, "missing database must fail readiness");
    const file = await fetch(origin + "/downloads/Zerion-X1-latest.apk", {
      signal: AbortSignal.timeout(8000),
    });
    assert.equal(file.status, 200);
    assert.equal(file.headers.get("x-zerion-release"), "current");
    assert.equal(
      createHash("sha256")
        .update(Buffer.from(await file.arrayBuffer()))
        .digest("hex"),
      meta.sha256,
    );
  }
  await burst(12, engines);
  const stopped = once(engines[0].child, "exit");
  engines[0].child.kill("SIGKILL");
  await stopped;
  await burst(4, engines.slice(1));
  times.sort((a, b) => a - b);
  console.log(
    JSON.stringify({
      passed: times.length,
      afterFailure: 64,
      localP95Ms: Math.ceil(times[Math.ceil(times.length * 0.95) - 1]),
    }),
  );
} finally {
  for (const { child } of engines)
    if (child.exitCode === null && !child.killed) child.kill("SIGKILL");
}
