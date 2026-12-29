import { randomBytes } from "node:crypto";

// Only constant route labels and status. Never export request bodies, URLs or identities.
export function routeSpan(
  name: string,
  status: number,
  ms: number,
  traceId?: string,
  parent?: string,
) {
  const end = BigInt(Date.now()) * 1000000n;
  const inherited =
    traceId && /^[a-f0-9]{32}$/i.test(traceId) && !/^0+$/.test(traceId);
  return {
    traceId: inherited ? traceId : randomBytes(16).toString("hex"),
    spanId: randomBytes(8).toString("hex"),
    ...(inherited &&
    parent &&
    /^[a-f0-9]{16}$/i.test(parent) &&
    !/^0+$/.test(parent)
      ? { parentSpanId: parent }
      : {}),
    name,
    kind: 2,
    startTimeUnixNano: String(end - BigInt(ms) * 1000000n),
    endTimeUnixNano: String(end),
    attributes: [
      { key: "http.response.status_code", value: { intValue: String(status) } },
    ],
    status: { code: status >= 500 ? 2 : 0 },
  };
}
export function exportBatch(spans: unknown[]) {
  return {
    resourceSpans: [
      {
        resource: {
          attributes: [
            { key: "service.name", value: { stringValue: "zerion-api" } },
          ],
        },
        scopeSpans: [{ scope: { name: "zerion.routes" }, spans }],
      },
    ],
  };
}
