import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";

export const tables = [
  "paper_accounts",
  "paper_positions",
  "paper_orders",
  "paper_trade_closures",
  "trading_risk_controls",
  "trading_kill_switches",
  "trade_journal",
  "strategies",
  "strategy_versions",
  "watchlists",
  "price_alerts",
  "chart_drawings",
];
function validate(raw: string) {
  const data = JSON.parse(raw);
  if (
    data?.version !== 1 ||
    !Number.isFinite(Date.parse(data.at)) ||
    Object.keys(data.tables).length !== tables.length ||
    !tables.every((t) => Array.isArray(data.tables[t]))
  )
    throw Error("Invalid workspace");
  return data.at as string;
}
function key(hex: string) {
  if (!/^[a-f0-9]{64}$/.test(hex)) throw Error("Storage key unavailable");
  return Buffer.from(hex, "hex");
}
export function seal(raw: string, hex: string) {
  const at = validate(raw),
    iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(hex), iv);
  cipher.setAAD(Buffer.from("zerion-workspace-v1:" + at));
  const body = Buffer.concat([cipher.update(gzipSync(raw)), cipher.final()]);
  if (body.length > 524288) throw Error("Snapshot size limit");
  return {
    at,
    version: 1,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    body: body.toString("base64"),
  };
}
export function unseal(archive: ReturnType<typeof seal>, hex: string) {
  if (archive.version !== 1 || archive.body.length > 700000)
    throw Error("Invalid archive");
  const tag = Buffer.from(archive.tag, "base64"),
    iv = Buffer.from(archive.iv, "base64");
  if (tag.length !== 16 || iv.length !== 12) throw Error("Corrupt archive");
  const cipher = createDecipheriv("aes-256-gcm", key(hex), iv);
  cipher.setAuthTag(tag);
  cipher.setAAD(Buffer.from("zerion-workspace-v1:" + archive.at));
  const plain = gunzipSync(
    Buffer.concat([
      cipher.update(Buffer.from(archive.body, "base64")),
      cipher.final(),
    ]),
    { maxOutputLength: 16 * 1024 * 1024 },
  ).toString("utf8");
  if (validate(plain) !== archive.at) throw Error("Timestamp mismatch");
  return plain;
}
