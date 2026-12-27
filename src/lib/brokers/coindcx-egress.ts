import { Agent, request } from "node:https";
import { isIPv4 } from "node:net";

// Optional operator-owned HTTPS CONNECT service. Never forward the signing secret.
function agentFor(proxy: string) {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (!major || major < 24 || (major === 24 && Number(minor) < 5))
    throw Error("Unsupported egress runtime");
  const url = new URL(proxy);
  if (
    url.protocol !== "https:" ||
    !url.hostname ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw Error("Invalid egress configuration");
  const options = { keepAlive: false, proxyEnv: { HTTPS_PROXY: url.href } };
  return new Agent(options);
}
function viaProxy(
  proxy: string,
  url: string,
  post?: { headers: Record<string, string>; body: string },
) {
  return new Promise<Response>((resolve, reject) => {
    const req = request(
      url,
      {
        agent: agentFor(proxy),
        method: post && !url.endsWith("/derivatives/futures/wallets") ? "POST" : "GET",
        headers: post?{...post.headers,"content-length":String(Buffer.byteLength(post.body))}:undefined,
        signal: AbortSignal.timeout(post ? 15000 : 4000),
      },
      (res) => {
        const parts: Buffer[] = [];
        let size = 0;
        res.on("data", (part: Buffer) => {
          size += part.length;
          if (size > 8_000_000) res.destroy(Error("Broker response too large"));
          else parts.push(part);
        });
        res.on("error", reject);
        res.on("end", () =>
          resolve(
            new Response(res.statusCode === 204 ? null : Buffer.concat(parts), {
              status: res.statusCode || 502,
            }),
          ),
        );
      },
    );
    req.on("error", reject);
    req.end(post?.body);
  });
}
let checked: { ip: string; until: number } | undefined;
export async function verifiedCoinIp() {
  const ip = process.env.COINDCX_FIXED_IPV4,
    proxy = process.env.COINDCX_HTTPS_PROXY;
  if (!ip || !proxy || !isIPv4(ip)) return null;
  if (checked?.ip === ip && checked.until > Date.now()) return ip;
  try {
    const r = await viaProxy(proxy, "https://api.ipify.org/");
    if (r.ok && (await r.text()).trim() === ip) {
      checked = { ip, until: Date.now() + 60000 };
      return ip;
    }
  } catch {
    /* Never log proxy credentials or show an unverified IP. */
  }
  return null;
}
export async function coinPrivatePost(
  path: string,
  headers: Record<string, string>,
  body: string,
) {
  if (!path.startsWith("/exchange/v1/"))
    throw Error("Invalid CoinDCX endpoint");
  const url = "https://api.coindcx.com" + path;
  const proxy = process.env.COINDCX_HTTPS_PROXY;
  if(path.endsWith("/derivatives/futures/wallets")&&!proxy)throw Error("Fixed outbound IP required");
  if (!proxy && !process.env.COINDCX_FIXED_IPV4)
    return fetch(url, {
      method: "POST",
      headers,
      body,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
  if (!proxy || !(await verifiedCoinIp()))
    throw Error("CoinDCX egress unavailable");
  try {
    return await viaProxy(proxy, url, { headers, body });
  } catch {
    throw Error("CoinDCX egress failed. Check order status before retrying.");
  }
}
