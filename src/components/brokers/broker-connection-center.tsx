"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Cable,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";

type Broker = {
  key: string;
  name: string;
  kind: "india" | "crypto" | "forex";
  availability?: "available" | "coming-soon";
  description?: string;
  createAccountUrl?: string;
  configured?: boolean;
  capabilities: {
    marketData: boolean;
    orders: boolean;
    positions: boolean;
    funds: boolean;
    websocket: boolean;
  };
};
type Connection = {
  id: string;
  broker_key?: string;
  brokerKey?: string;
  status?: string;
};
type Config = Record<string, { configured: boolean; fixedIp?:string|null }>;
type Health = {
  state?: string;
  healthy?: boolean;
  reconnectRequired?: boolean;
  error?: string;
};

export function BrokerConnectionCenter() {
  useEffect(()=>{const m=new URLSearchParams(location.search).get("market");if(m==="crypto"||m==="forex")setMarket(m)},[]);
  const [copied,copy]=useState(false);
  const [market,setMarket]=useState<"india"|"crypto"|"forex">("india");
  const [bridge,showBridge]=useState("Checking MT5 gateway…");
  useEffect(()=>{
   if(market!=="forex")return;
   const c=new AbortController();
   const check=()=>fetch("/api/brokers/mt5-health",{cache:"no-store",signal:c.signal}).then(r=>r.json()).then(b=>{
     if(!c.signal.aborted)showBridge(b.data?.ready?"Gateway and terminal worker reachable. Account verification is separate.":b.data?.gatewayReachable?"Gateway online. Terminal worker is still starting.":"Gateway unavailable. Retry shortly.");
   }).catch(()=>{if(!c.signal.aborted)showBridge("Unable to check MT5 status.")});
   void check();const t=setInterval(()=>void check(),30000);
   return ()=>{c.abort();clearInterval(t)};
  },[market]);
  const [replaceKey,expand]=useState(false);
  const [catalog, setCatalog] = useState<Broker[]>([]),
    [connections, setConnections] = useState<Connection[]>([]),
    [config, setConfig] = useState<Config>({}),
    [health, setHealth] = useState<Record<string, Health>>({});
  const [busy, setBusy] = useState<string | null>(null),
    [message, setMessage] = useState("");
  const [coinDcxApiKey, setCoinDcxApiKey] = useState(""),
    [coinDcxApiSecret, setCoinDcxApiSecret] = useState("");
  const [mt5Login, setMt5Login] = useState(""),
    [mt5Password, setMt5Password] = useState(""),
    [mt5Server, setMt5Server] = useState(""),
    [mt5Environment, setMt5Environment] = useState<"demo" | "real">("demo");

  const pending = useRef<AbortController|null>(null);
  const load = useCallback(async () => {
    pending.current?.abort();
    const controller=new AbortController();
    pending.current=controller;
    const timeout=window.setTimeout(()=>controller.abort(),24000);
    async function read(path:string) {
      const result=await fetch("/api/brokers"+path,{cache:"no-store",signal:controller.signal});
      if(!result.ok)throw new Error();
      return (await result.json()).data;
    }
    void read("/health").then(data=>{
      if(!controller.signal.aborted)setHealth(data?.brokers??{});
    }).catch(()=>{if(pending.current===controller)setHealth({})}).finally(()=>clearTimeout(timeout));
    try {
      const [data,settings]=await Promise.all([read(""),read("/config-status")]);
      if(controller.signal.aborted)return;
      setCatalog(data?.catalog??[]);
      setConnections(data?.connections??[]);
      setConfig(settings??{});
    } catch {
      if(pending.current===controller)setMessage("Could not refresh accounts. Try again.");
    }
  }, []);
  useEffect(() => {
    void load();
    const t = window.setInterval(() => {
      if (!document.hidden) void load();
    }, 30000);
    return () => {pending.current?.abort();window.clearInterval(t)};
  }, [load]);

  const visible = useMemo(
    () => catalog.filter((x) => x.kind === market),
    [catalog, market],
  );
  const connectionFor = (key: string) =>
    connections.find((x) => (x.broker_key ?? x.brokerKey) === key);
  const stateFor = (key: string, c?: Connection) =>
    health[key]?.state ?? c?.status ?? "disconnected";

  async function connect(broker: Broker,reuseSaved=false) {
    setBusy(broker.key);
    setMessage("");
    try {
      let payload: Record<string, unknown> = { brokerKey: broker.key };
      if (broker.key==="coindcx"&&reuseSaved)payload.reuseSaved=true;
      else if (broker.key === "coindcx") {
        if (!coinDcxApiKey.trim() || !coinDcxApiSecret.trim()) {
          setMessage("Enter CoinDCX API Key and API Secret first.");
          return;
        }
        payload = {
          ...payload,
          apiKey: coinDcxApiKey.trim(),
          apiSecret: coinDcxApiSecret.trim(),
        };
      }
      if (broker.key === "exness-mt5") {
        if (!mt5Login.trim() || !mt5Password || !mt5Server.trim()) {
          setMessage("Enter MT5 login, trading password and exact MT5 server.");
          return;
        }
        payload = {
          ...payload,
          mt5Login: mt5Login.trim(),
          mt5Password,
          mt5Server: mt5Server.trim(),
          mt5Environment,
        };
        setMessage("Checking your account connection.");
      }
      const r = await fetch("/api/brokers", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        }),
        j = await r.json().catch(() => ({}));
      if (!r.ok) {
        setMessage(
          broker.key==="coindcx"?(j.error?.code==="NO_SAVED_KEY"?"Saved key unavailable. Choose a different API key.":r.status===503?"CoinDCX verification is temporarily unavailable. Your saved key was not changed.":j.error?.code==="IP_RESTRICTED"?"CoinDCX rejected the server IP. Check your API key IP settings.":"CoinDCX could not verify the key. Check the matching secret, key permissions and IP restrictions."):`${broker.name} could not connect. Check your account details and try again.`,
        );
        return;
      }
      if (j.data?.authorizationUrl) {
        window.location.assign(j.data.authorizationUrl);
        return;
      }
      if (broker.key === "coindcx") {
        expand(false);setCoinDcxApiKey("");
        setCoinDcxApiSecret("");
      }
      if (broker.key === "exness-mt5") {
        setMt5Password("");
        if (j.data?.pending) {
          setMessage("Connection verification is pending. Try again shortly.");
          await load();
          return;
        }
      }
      setMessage(`${broker.name} connected successfully.`);
      await load();
    } catch {
      setMessage("Connection request could not be completed. Try again.");
    } finally {
      setBusy(null);
    }
  }
  async function retryMt5() {
    setBusy("exness-mt5");
    setMessage("Retrying saved MT5 verification…");
    try {
      const r = await fetch("/api/brokers/mt5-verify", { method: "POST" }),
        j = await r.json().catch(() => ({}));
      setMessage(
        r.ok && j.data?.connected
          ? "Exness MT5 connected successfully."
          : "Connection is not ready yet. Try again.",
      );
      await load();
    } catch {
      setMessage("Connection request could not be completed. Try again.");
    } finally {
      setBusy(null);
    }
  }
  async function disconnect(b: Broker, c: Connection) {
    if (!window.confirm(`Disconnect ${b.name} from Zerion X1?`)) return;
    setBusy(b.key);
    try {
      const r = await fetch(`/api/brokers?id=${encodeURIComponent(c.id)}`, {
          method: "DELETE",
        }),
        j = await r.json().catch(() => ({}));
      setMessage(
        r.ok ? `${b.name} disconnected.` : "Unable to disconnect. Try again.",
      );
      await load();
    } catch {
      setMessage("Connection request could not be completed. Try again.");
    } finally {
      setBusy(null);
    }
  }
  const healthLabel = (b: Broker, c?: Connection) => {
    const h = health[b.key],
      s = stateFor(b.key, c);
    if (h?.healthy) return "Connected · verified";
    if (s === "authorizing" || s === "pending") return "Verification pending";
    if (s === "auth-required" || h?.reconnectRequired)
      return "Reconnect required";
    if (c) return "Saved · connection unavailable";
    return (config[b.key]?.configured ?? b.configured)
      ? "Ready to connect"
      : "Temporarily unavailable";
  };

  return (
    <div className="space-y-6">
      <section className="zx-provider-intro">
        <div>
          <p className="eyebrow">BROKER CONNECTIVITY</p>
          <h2>
            {market === "india"
              ? "Indian Markets"
              : market === "crypto"
                ? "Crypto"
                : "Forex"}
          </h2>

        </div>
        <button onClick={() => void load()} className="zx-secondary-action">
          <RefreshCw className="mr-2 h-4 w-4" />
          Refresh connections
        </button>
      </section>
      <div className="zx-market-tabs">
        {(["india", "forex", "crypto"] as const).map((v) => (
          <button
            key={v}
            disabled={!!busy} aria-pressed={market===v} onClick={() => {setMessage("");setMarket(v);history.replaceState(null,"","?market="+v)}}
            className={market === v ? "is-active" : ""}
          >
            <span>
              {v === "india"
                ? "Indian Markets"
                : v === "forex"
                  ? "Forex"
                  : "Crypto"}
            </span>
          </button>
        ))}
      </div>
      {message ? (
        <div className="zx-final-message">
          <ShieldAlert className="h-4 w-4" />
          <p>{message}</p>
        </div>
      ) : null}
      <div className="grid gap-5">
        {visible.map((b) => {
          const c = connectionFor(b.key),
            h = health[b.key] ?? {},
            state = stateFor(b.key, c),
            connected = h.healthy === true,
            configured = config[b.key]?.configured ?? b.configured ?? false,
            reauth = h.reconnectRequired === true || state === "auth-required" || state==="missing-credentials",
            saved = Boolean(c);
          return (
            <article className="zx-broker-card" key={b.key}>
              <div className="zx-broker-card__top">
                <span className="x1-menu-icon">
                  {b.key === "coindcx" ? (
                    <KeyRound className="h-4 w-4" />
                  ) : (
                    <Cable className="h-4 w-4" />
                  )}
                </span>
                <span className="data-badge">{healthLabel(b, c)}</span>
              </div>
              <h3>{b.name}</h3>
              <p>
                {reauth
                  ? "Your account needs authorization again."
                  : connected
                    ? "Your account is connected."
                    : b.description}
              </p>
              {b.key==="coindcx"&&<section className="coin-ip">
               <strong>CoinDCX · IP binding</strong>
               {config.coindcx?.fixedIp?<><p>Bind this server address to your CoinDCX API key.</p><button className="z-control" onClick={async()=>{try{await navigator.clipboard.writeText(config.coindcx!.fixedIp!);copy(true)}catch{setMessage("Select and copy the displayed IP manually.")}}}>{config.coindcx.fixedIp} · {copied?"Copied":"Copy IP"}</button></>:<p>No verified fixed server IP yet. New API keys require IP binding. Keep your current key and wait for a verified address. Public prices and paper trading remain available.</p>}
               <a target="_blank" rel="noopener noreferrer" href="https://coindcx.com/blog/announcements/mandatory-security-update-for-coindcx-api-traders">CoinDCX IP rules ↗</a>
              </section>}
              {b.key==="coindcx"&&!connected&&<div className="space-y-3">
              <div className="flex flex-wrap gap-3"><a className="z-solid" target="_blank" rel="noopener noreferrer" href="https://coindcx.com/login">Sign in to CoinDCX ↗</a>
              <a className="z-control" target="_blank" rel="noopener noreferrer" href="https://coindcx.com/api/help/API%20Dashboard/Generation%20of%20Key%20and%20Secret">API key guide ↗</a></div>
              <p>Prices are public. Link your account once with a key and secret. Enter your phone number and OTP only on CoinDCX.</p></div>}
              {b.key==="coindcx"&&<details className="z-card" open={!!config.coindcx?.fixedIp&&!connected&&(!saved||replaceKey)}>
                <summary>Where do I get my CoinDCX API keys?</summary>
                <ol className="list-decimal pl-5 space-y-2">
                 <li>Sign in on the <a href="https://coindcx.com/" target="_blank" rel="noopener noreferrer"><u>CoinDCX website ↗</u></a> and select your profile icon.</li>
                 <li>Open Profile → API Dashboard → Create API Key. Name it Zerion X1.</li>
                 <li>Bind the verified Zerion server IP, not your phone IP. Grant only the permissions you need. Keep withdrawals off and complete CoinDCX verification.</li>
                 <li>Copy the key and secret into the matching fields below. Save the secret privately before closing CoinDCX.</li>
                 <li>Connect, then check the account status. If a secret was lost, revoke that key and create a replacement.</li>
                </ol>
              </details>}
              {b.key==="exness-mt5"&&!connected&&<details className="z-card" open>
                <summary>Connect an Exness MT5 account</summary><p role="status">{bridge}</p>
                <p>In Exness Personal Area, open My Accounts → your MT5 account → Account information. Copy the numeric login and exact server. Match Demo or Real. Use the trading password for this account.</p>
                <p>If the bridge is offline, retry verification when it returns. Saving credentials alone does not confirm the connection.</p>
              </details>}
              {b.key==="coindcx"&&saved&&!connected&&<button className="z-control" onClick={()=>expand(!replaceKey)}>{replaceKey?"Use saved connection":"Use a different API key"}</button>}
              {b.key === "coindcx" && !connected && (!saved||replaceKey) ? (
                <div className="zx-coindcx-connect">
                  <label>

                    <span>CoinDCX API Key</span>
                    <input
                      value={coinDcxApiKey}
                      onChange={(e) => setCoinDcxApiKey(e.target.value)}
                    />
                  </label>
                  <label>
                    <span>CoinDCX API Secret</span>
                    <input
                      type="password"
                      value={coinDcxApiSecret}
                      onChange={(e) => setCoinDcxApiSecret(e.target.value)}
                    />
                  </label>
                </div>
              ) : null}
              {b.key === "exness-mt5" &&
              !connected && (!saved||reauth||state==="disconnected") &&
              state !== "authorizing" ? (
                <div className="zx-coindcx-connect">
                  <label>
                    <span>MT5 Login</span>
                    <input
                      inputMode="numeric"
                      value={mt5Login}
                      onChange={(e) => setMt5Login(e.target.value)}
                    />
                  </label>
                  <label>
                    <span>Trading Password</span>
                    <input
                      type="password"
                      value={mt5Password}
                      onChange={(e) => setMt5Password(e.target.value)}
                    />
                  </label>
                  <label>
                    <span>MT5 Server</span>
                    <input
                      value={mt5Server}
                      onChange={(e) => setMt5Server(e.target.value)}
                      placeholder="Exact Exness MT5 server name"
                    />
                  </label>
                  <label>
                    <span>Environment</span>
                    <select
                      value={mt5Environment}
                      onChange={(e) =>
                        setMt5Environment(
                          e.target.value === "real" ? "real" : "demo",
                        )
                      }
                    >
                      <option value="demo">Demo</option>
                      <option value="real">Real</option>
                    </select>
                  </label>
                </div>
              ) : null}
              <div className="zx-broker-actions">
                {connected && c ? (
                  <>
                    <button disabled className="zx-primary-action">
                      <CheckCircle2 className="mr-2 h-4 w-4" />
                      Verified
                    </button>
                    <button
                      disabled={busy === b.key}
                      onClick={() => void disconnect(b, c)}
                      className="zx-secondary-action"
                    >
                      Disconnect
                    </button>
                  </>
                ) : b.key === "exness-mt5" && saved && !reauth && state!=="disconnected" ? (
                  <>
                    <button
                      disabled={busy === b.key}
                      onClick={() => void retryMt5()}
                      className="zx-primary-action"
                    >
                      Retry saved verification
                    </button>
                    <button
                      disabled={busy === b.key}
                      onClick={() => void disconnect(b, c!)}
                      className="zx-secondary-action"
                    >
                      Remove saved link
                    </button>
                  </>
                ) : saved && !reauth && c && b.key!=="coindcx" && b.key!=="upstox" && state!=="disconnected" ? (
                  <>
                    <button disabled className="zx-primary-action">
                      Saved link · provider temporarily unavailable
                    </button>
                    <button
                      disabled={busy === b.key}
                      onClick={() => void disconnect(b, c)}
                      className="zx-secondary-action"
                    >
                      Disconnect
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      disabled={busy === b.key || !configured}
                      onClick={() => void connect(b,b.key==="coindcx"&&saved&&!replaceKey)}
                      className="zx-primary-action"
                    >
                      {busy === b.key
                        ? "Connecting securely…"
                        : b.key==="coindcx"&&saved&&!replaceKey?"Retry saved connection": reauth
                          ? "Reconnect account"
                          : "Connect account"}
                    </button>
                    {c && reauth ? (
                      <button
                        disabled={busy === b.key}
                        onClick={() => void disconnect(b, c)}
                        className="zx-secondary-action"
                      >
                        Remove saved link
                      </button>
                    ) : null}
                    {b.createAccountUrl ? (
                      <a
                        href={b.createAccountUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="zx-secondary-action"
                      >
                        Create account <ExternalLink className="ml-2 h-4 w-4" />
                      </a>
                    ) : null}
                  </>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
