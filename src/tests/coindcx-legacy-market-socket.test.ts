// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";
import { createLegacyMarketSocket } from "@/lib/market-data/providers/coindcx/legacy-market-socket";
import type { SocketLike } from "@/lib/market-data/providers/coindcx/socket";

let server: WebSocketServer | undefined;
let client: SocketLike | undefined;
afterEach(async () => {
  client?.close(); client = undefined;
  if (server) {
    for (const peer of server.clients) peer.terminate();
    await new Promise<void>(resolve => server!.close(() => resolve()));
    server = undefined;
  }
});
async function listen() {
  server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await new Promise<void>(resolve => server!.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No test server address");
  return "ws://127.0.0.1:" + address.port + "/socket.io/";
}
function waitFor(fn: () => boolean, timeout = 4000) {
  return new Promise<void>((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      if (fn()) resolve();
      else if (Date.now() - start > timeout) reject(new Error("Timed out waiting for protocol event"));
      else setTimeout(tick, 10);
    };
    tick();
  });
}
describe("CoinDCX legacy wire transport", () => {
  it("negotiates EIO 3, joins, handles valid public and private events, and heartbeats", async () => {
    const endpoint = await listen();
    const frames: string[] = [];
    const events: unknown[] = [];
    let path = "";
    server!.on("connection", (peer, request) => {
      path = request.url ?? "";
      peer.send('0{"sid":"fixture","pingInterval":40,"pingTimeout":1000}');
      peer.send("40");
      peer.on("message", raw => {
        const frame = raw.toString(); frames.push(frame);
        if (frame === "2") peer.send("3");
        if (frame.startsWith("42")) {
          peer.send('42["new-trade",{"price":100}]');
          peer.send('42["balance-update",{"balance":10}]');
          peer.send('42["unexpected",{"price":999}]');
          peer.send("42[malformed");
        }
      });
    });
    client = createLegacyMarketSocket(endpoint);
    client.on("connect", () => client!.emit("join", { channelName: "B-BTC_USDT@trades" }));
    client.on("new-trade", data => events.push(data));
    client.on("balance-update", data => events.push(data));
    client.on("unexpected", data => events.push(data));
    await waitFor(() => events.length === 2 && frames.includes("2"));
    expect(path).toBe("/socket.io/?EIO=3&transport=websocket");
    expect(frames).toContain('42["join",{"channelName":"B-BTC_USDT@trades"}]');
    expect(events).toEqual([{price:100},{balance:10}]);
    client.emit("leave", { channelName: "B-BTC_USDT@trades" });
    await waitFor(() => frames.some(x => x.startsWith('42["leave"')));
  });
  it("reconnects and triggers resubscription after transport loss", async () => {
    const endpoint = await listen();
    let connections = 0, opens = 0, closes = 0, joins = 0;
    server!.on("connection", peer => {
      connections++;
      peer.send('0{"sid":"fixture","pingInterval":1000,"pingTimeout":1000}');
      peer.send("40");
      peer.on("message", raw => {
        if (raw.toString().startsWith('42["join"')) {
          joins++;
          if (connections === 1) peer.terminate();
        }
      });
    });
    client = createLegacyMarketSocket(endpoint);
    client.on("connect", () => { opens++; client!.emit("join",{channelName:"test"}); });
    client.on("disconnect", () => { closes++; });
    await waitFor(() => opens === 2 && joins === 2);
    expect(connections).toBe(2); expect(closes).toBe(1);
  });
  it("rejects insecure remote URLs and malformed handshakes", async () => {
    expect(() => createLegacyMarketSocket("ws://example.com/socket.io/")).toThrow();
    const endpoint = await listen();
    let errors = 0, opens = 0;
    server!.on("connection", peer => peer.send('0{"sid":"fixture","pingInterval":0,"pingTimeout":1000}'));
    client = createLegacyMarketSocket(endpoint);
    client.on("connect_error", () => { errors++; });
    client.on("connect", () => { opens++; });
    await waitFor(() => errors > 0);
    expect(opens).toBe(0);
  });
});
