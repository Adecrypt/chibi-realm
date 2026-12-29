"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const CONTRACT = "0x8071628bb4d65b05c7e319942774737643b1625b";
const OS = "https://opensea.io/collection/chibi-realm-";
const itemUrl = (id: number) => `https://opensea.io/item/robinhood/${CONTRACT}/${id}`;
const short = (a?: string | null) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "—");
const fmt = (n?: number | null, d = 4) => (n === null || n === undefined ? "—" : Number(n).toFixed(d).replace(/0+$/, "").replace(/\.$/, ""));
const tier = (c: number) => (c >= 5 ? "Realm Royalty" : c >= 3 ? "Realm Keeper" : c >= 1 ? "Holder" : "Visitor");
async function api(path: string, init?: RequestInit) { const r = await fetch(path, init); return r.json().catch(() => ({ status: "unavailable" })); }
const post = (path: string, body: any) => api(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

declare global { interface Window { ethereum?: any } }
async function ensureChain() {
  const eth = window.ethereum; if (!eth) throw new Error("No wallet found. Install MetaMask or Rabby, or paste an address to preview.");
  try { await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x1237" }] }); }
  catch (e: any) {
    if (e?.code === 4902) await eth.request({ method: "wallet_addEthereumChain", params: [{ chainId: "0x1237", chainName: "Robinhood Chain", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://rpc.mainnet.chain.robinhood.com"], blockExplorerUrls: ["https://robinhoodchain.blockscout.com"] }] });
    else throw e;
  }
}
async function sendTx(from: string, tx: { to: string; value: string; data: string }) {
  await ensureChain();
  const value = "0x" + BigInt(tx.value || "0").toString(16);
  return window.ethereum.request({ method: "eth_sendTransaction", params: [{ from, to: tx.to, value, data: tx.data }] });
}

export default function Home() {
  const [stats, setStats] = useState<any>(null);
  const [listings, setListings] = useState<any[]>([]);
  const [activity, setActivity] = useState<any[]>([]);
  const [royalty, setRoyalty] = useState<any>(null);
  const [census, setCensus] = useState<any>(null);
  const [history, setHistory] = useState<any>(null);
  const [account, setAccount] = useState<string | null>(null);
  const [preview, setPreview] = useState("");
  const [hub, setHub] = useState<any>(null);
  const [hubMsg, setHubMsg] = useState("");
  const [buy, setBuy] = useState<any>(null);
  const [notice, setNotice] = useState("");

  const loadAll = useCallback(async () => {
    const [s, l, a, r, c, col] = await Promise.all([
      api("/api/stats"), api("/api/listings"), api("/api/activity"), api("/api/royalty"), api("/api/census"), api("/api/collection"),
    ]);
    if (s.status === "ready") setStats(s);
    if (l.status === "ready") setListings(l.listings);
    if (a.status === "ready") setActivity(a.events);
    if (r.status === "ready") setRoyalty(r);
    if (c.status === "ready") setCensus(c);
    if (col.status === "ready") setHistory(col.floorHistory);
  }, []);
  useEffect(() => { loadAll(); const t = setInterval(loadAll, 15 * 60e3); return () => clearInterval(t); }, [loadAll]);

  const loadHub = useCallback(async (address: string) => {
    setHubMsg("Reading the chain…");
    const h = await api(`/api/holdings?address=${address}`);
    if (h.status === "ready") { setHub(h); setHubMsg(""); } else setHubMsg(h.error || "Could not load holdings.");
  }, []);
  useEffect(() => { if (account) loadHub(account); }, [account, loadHub]);

  async function connect() {
    try {
      if (!window.ethereum) { setNotice("No wallet found in this browser. Install MetaMask or Rabby, or paste an address below to preview."); return; }
      const accs = await window.ethereum.request({ method: "eth_requestAccounts" });
      await ensureChain().catch(() => {});
      setAccount(accs[0]);
    } catch (e: any) { setNotice(e?.message || "Connection rejected."); }
  }
  const viewing = account || (hub?.address as string | undefined);
  const floor = stats?.floor ?? listings[0]?.price ?? null;

  return (
    <>
      <nav><div className="in">
        <span className="brand">🏰 Chibi Realm</span>
        <a href="#floor">Shop the floor</a><a href="#card">Realm Card</a><a href="#census">Census</a>
        <a href="#hub">My Realm</a><a href="#drops">Drops</a><a href="#activity">Activity</a>
        <span style={{ flex: 1 }} />
        {account ? <button className="btn ghost" onClick={() => { setAccount(null); setHub(null); }}>{short(account)} · Disconnect</button>
          : <button className="btn alt" onClick={connect}>Connect wallet</button>}
        <a className="btn" href={OS} target="_blank" rel="noreferrer">Buy on OpenSea ↗</a>
      </div></nav>

      <div className="wrap">
        <header className="hero" style={stats?.banner ? { backgroundImage: `linear-gradient(rgba(27,15,51,.72),rgba(76,29,149,.82)),url(${stats.banner})`, backgroundSize: "cover", backgroundPosition: "center" } : undefined}>
          <span className="pill">● Mint ended — secondary market only</span>
          <h1>1,111 tiny chibis.<br />One big <span className="hl">realm.</span></h1>
          <p style={{ maxWidth: 640, margin: "0 auto 18px" }}>Hand-styled little characters on Robinhood Chain. Buy directly here, make your Realm Card, check your rarity rank — and hold 3+ Chibis to unlock upcoming OpenSea drops and your eligibility for them.</p>
          <div className="row" style={{ justifyContent: "center" }}>
            <a className="btn" href="#floor">Shop the floor — buy here</a>
            <a className="btn alt" href="#hub">👛 My Realm hub</a>
            <a className="btn ghost" href="#card">Make a Realm Card</a>
            <a className="btn ghost" href="https://x.com/chibirealm" target="_blank" rel="noreferrer">𝕏 Follow @chibirealm</a>
          </div>
          {stats && <p className="muted" style={{ marginTop: 16 }}>Floor {fmt(stats.floor, 7)} ETH · {stats.owners ?? "—"} owners in the realm · {fmt(stats.volume)} ETH traded</p>}
        </header>

        {notice && <div className="err" role="alert">{notice} <button className="btn ghost" onClick={() => setNotice("")}>Dismiss</button></div>}

        <div className="stats" aria-label="Live collection stats">
          <div className="stat"><b>{floor ? `${fmt(floor, 7)} ETH` : "—"}</b><span>Floor price</span></div>
          <div className="stat"><b>{stats?.owners ?? "—"}</b><span>Owners</span></div>
          <div className="stat"><b>{stats?.supply ?? 1111}</b><span>Total supply</span></div>
          <div className="stat"><b>{stats ? `${fmt(stats.volume)} ETH` : "—"}</b><span>Total volume</span></div>
        </div>
        <div className="row"><button className="btn ghost" onClick={loadAll}>↻ Refresh live data</button>
          <span className="muted">{stats ? `Updated ${new Date(stats.updatedAt).toLocaleTimeString()} · refreshes every 15 minutes` : "Loading live stats from OpenSea…"}</span></div>
        <FloorHistory history={history} />

        <section id="floor">
          <h2>🛒 Shop the floor</h2>
          <p className="sub">The cheapest Chibis right now — buy here with your wallet, or open the exact item on OpenSea.</p>
          {listings.length === 0 ? <p className="muted">Loading live listings… if this persists, <a href={OS} target="_blank" rel="noreferrer">shop on OpenSea</a>.</p> :
            <div className="grid">{listings.map((l) => (
              <div className="card" key={l.tokenId}>
                {l.image ? <img src={l.image} alt={`Chibi Realm #${l.tokenId}`} loading="lazy" /> : <div style={{ aspectRatio: "1", display: "grid", placeItems: "center", fontSize: 48 }}>🐣</div>}
                <div className="row" style={{ justifyContent: "space-between" }}><b>#{l.tokenId}</b><span className="price">{fmt(l.price, 7)} ETH</span></div>
                <div className="row" style={{ marginTop: 8 }}>
                  <button className="btn" onClick={() => setBuy(l)}>Buy here</button>
                  <a className="btn ghost" href={itemUrl(l.tokenId)} target="_blank" rel="noreferrer">OpenSea ↗</a>
                </div>
              </div>))}</div>}
        </section>

        <ChibiOfDay census={census} listings={listings} onBuy={setBuy} />
        <RealmCard census={census} />
        <Census census={census} listings={listings} onBuy={setBuy} />

        <section id="hub">
          <h2>👛 My Realm</h2>
          <p className="sub">Connect your wallet to see your Chibis, tier, offers and listings — or paste any address for a read-only preview. Never share your seed phrase; this site will never ask for it.</p>
          <div className="row">
            {account ? <><span className="tag">{short(account)}</span><button className="btn ghost" onClick={() => navigator.clipboard?.writeText(account)}>Copy address</button></>
              : <button className="btn alt" onClick={connect}>Connect wallet</button>}
            <input aria-label="Paste wallet address" placeholder="Paste address (read-only preview)" value={preview} onChange={(e) => setPreview(e.target.value)} style={{ minWidth: 280 }} />
            <button className="btn ghost" onClick={() => preview && loadHub(preview.trim())}>Preview</button>
          </div>
          {hubMsg && <p className="muted">{hubMsg}</p>}
          {hub && <Hub hub={hub} account={account} floor={floor} onBuy={setBuy} reload={() => loadHub(hub.address)} />}
        </section>

        <Drops hub={hub} account={account} connect={connect} />
        <HoldersChat hub={hub} account={account} connect={connect} />

        <section id="activity">
          <h2>⚡ Realm activity</h2>
          <p className="sub">Recent real sales, listings and offers from OpenSea.</p>
          {activity.length === 0 ? <p className="muted">No recent activity returned right now — check back soon.</p> :
            <div className="grid">{activity.map((e, i) => (
              <div className="card" key={i}>
                {e.image && <img src={e.image} alt="" loading="lazy" />}
                <b style={{ textTransform: "capitalize" }}>{e.type.replace("_", " ")}</b>{e.tokenId ? ` · #${e.tokenId}` : ""}
                <div className="price">{e.price ? `${fmt(e.price, 7)} ${e.symbol}` : ""}</div>
                <div className="muted">{e.at ? new Date(e.at).toLocaleString() : ""}</div>
              </div>))}</div>}
        </section>

        <section>
          <h2>👑 Royalty board</h2>
          <p className="sub">Top holders, read directly on-chain.{royalty ? ` ${royalty.totalHolders} holders in total.` : ""}</p>
          {royalty ? <table><thead><tr><th>#</th><th>Wallet</th><th>Chibis</th><th>Tier</th></tr></thead>
            <tbody>{royalty.top.map((r: any, i: number) => <tr key={r.address}><td>{i + 1}</td><td>{short(r.address)}</td><td>{r.count}</td><td><span className="tag">{tier(r.count)}</span></td></tr>)}</tbody></table>
            : <p className="muted">Loading holders from chain…</p>}
        </section>

        <section>
          <h2>❓ FAQ</h2>
          <p><b>How do I buy?</b> Connect a wallet with ETH on Robinhood Chain and use “Buy here”, or buy on OpenSea. The mint has ended — secondary market only.</p>
          <p><b>What do holders get?</b> A My Realm hub with your Chibis, tier, offers and listing tools; holders-chat access at 1+ Chibi; and the Upcoming Drops explorer at 3+ Chibis. No promises beyond what's on this page.</p>
          <p><b>Is signing safe?</b> Verification signatures are free messages — no gas, no approval, they cannot move funds. Purchases/listings always show the exact token and price before you sign.</p>
        </section>

        <footer className="muted" style={{ textAlign: "center", marginTop: 60 }}>
          <h2 style={{ color: "#f5efff" }}>Your chibi is waiting in the realm.</h2>
          <div className="row" style={{ justifyContent: "center" }}>
            <a className="btn" href="#floor">Shop the floor</a>
            <a className="btn ghost" href={OS} target="_blank" rel="noreferrer">OpenSea ↗</a>
            <a className="btn ghost" href="https://x.com/chibirealm" target="_blank" rel="noreferrer">𝕏 @chibirealm</a>
          </div>
          <p>Contract {CONTRACT} · Robinhood Chain (4663)</p>
        </footer>
      </div>

      <div className="sticky-buy"><span><b>{floor ? `${fmt(floor, 7)} ETH` : "—"}</b> floor</span><a className="btn" href="#floor">Buy a Chibi</a></div>
      {buy && <BuyModal listing={buy} account={account} connect={connect} close={() => setBuy(null)} done={() => { loadAll(); if (viewing) loadHub(viewing); }} />}
    </>
  );
}

function FloorHistory({ history }: { history: any }) {
  const pts = history?.points || [];
  if (!pts.length) return null;
  const vals = pts.map((p: any) => p.floor).filter((v: any) => v);
  const min = Math.min(...vals), max = Math.max(...vals);
  const path = pts.filter((p: any) => p.floor).map((p: any, i: number, a: any[]) =>
    `${(i / Math.max(1, a.length - 1)) * 100},${36 - ((p.floor - min) / (max - min || 1)) * 32}`).join(" ");
  return <div className="card" style={{ marginTop: 14 }}>
    <b>Floor history</b> <span className="muted">tracking since {new Date(pts[0].at).toLocaleDateString()}{history.persistent ? "" : " (in-memory until KV is configured)"}</span>
    <svg viewBox="0 0 100 40" style={{ width: "100%", height: 60 }} preserveAspectRatio="none"><polyline points={path} fill="none" stroke="#ffd166" strokeWidth="1.6" /></svg>
  </div>;
}

function ChibiOfDay({ census, listings, onBuy }: any) {
  const day = Math.floor(Date.now() / 86400e3);
  const id = (day % 1111) + 1;
  const t = census?.tokens?.find((x: any) => x.id === id);
  const listing = listings.find((l: any) => l.tokenId === id);
  const next = new Date(); next.setUTCHours(24, 0, 0, 0);
  return <section><h2>🌟 Chibi of the Day</h2>
    <p className="sub">Same pick for everyone, rotates at UTC midnight ({next.toLocaleTimeString()} your time).</p>
    <div className="card" style={{ maxWidth: 420 }}>
      {t?.image ? <img src={t.image} alt={`Chibi Realm #${id}`} /> : <div style={{ aspectRatio: "1", display: "grid", placeItems: "center", fontSize: 64 }}>🐣</div>}
      <h3>Chibi Realm #{id}</h3>
      {t?.rank && <p className="muted">Rarity rank #{t.rank} of 1,111</p>}
      <div>{(t?.traits || []).map((tr: any) => <span className="tag" key={tr.type}>{tr.type}: {tr.value}</span>)}</div>
      <div className="row" style={{ marginTop: 10 }}>
        {listing ? <button className="btn" onClick={() => onBuy(listing)}>Buy for {fmt(listing.price, 7)} ETH</button>
          : <a className="btn ghost" href={itemUrl(id)} target="_blank" rel="noreferrer">View on OpenSea ↗</a>}
        <a className="btn alt" href="#card">Make its Realm Card</a>
      </div>
    </div></section>;
}

function RealmCard({ census }: any) {
  const [id, setId] = useState("458"); const [token, setToken] = useState<any>(null); const [msg, setMsg] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  async function load(n: number) {
    if (!Number.isInteger(n) || n < 1 || n > 1111) { setMsg("Enter a token number between 1 and 1,111."); return; }
    setMsg("Fetching real artwork & traits…");
    const t = census?.tokens?.find((x: any) => x.id === n);
    const data = t || (await api(`/api/token/${n}`)).token;
    if (!data) { setMsg(`Couldn't load Chibi Realm #${n}. Try again.`); return; }
    setToken(data); setMsg("");
  }
  useEffect(() => { if (!token || !canvasRef.current) return; drawCard(canvasRef.current, token); }, [token]);
  const realm = token?.traits?.find((t: any) => /type|realm/i.test(t.type))?.value || "Realm";
  const shareText = token ? `Meet my Chibi Realm #${token.id} 🏰 Realm Card made on the official site. @chibirealm ${OS}` : "";
  return <section id="card"><h2>🪪 Realm Card generator</h2>
    <p className="sub">Enter any token #1–1,111 and get a downloadable card from its real artwork and traits. Realm/class is a website label, not an on-chain trait.</p>
    <div className="row">
      <input aria-label="Token number" inputMode="numeric" value={id} onChange={(e) => setId(e.target.value)} style={{ width: 130 }} />
      <button className="btn" onClick={() => load(Number(id))}>Make my card</button>
      <button className="btn alt" onClick={() => { const n = 1 + Math.floor(Math.random() * 1111); setId(String(n)); load(n); }}>🎲 Random Chibi</button>
      {[458, 163, 1, 1111].map((n) => <button key={n} className="btn ghost" onClick={() => { setId(String(n)); load(n); }}>#{n}</button>)}
    </div>
    {msg && <p className="muted">{msg}</p>}
    {token && <div className="row" style={{ alignItems: "flex-start", marginTop: 16 }}>
      <canvas ref={canvasRef} width={1080} height={1350} className="card-canvas" aria-label={`Realm Card for token ${token.id}`} />
      <div>
        <h3>Chibi Realm #{token.id} · {realm}</h3>
        <div>{token.traits.map((t: any) => <span className="tag" key={t.type}>{t.type}: {t.value}</span>)}</div>
        {token.rank && <p className="muted">Rarity rank #{token.rank} · score {token.score}</p>}
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn" onClick={() => { const a = document.createElement("a"); a.download = `chibi-realm-${token.id}-card.png`; a.href = canvasRef.current!.toDataURL("image/png"); a.click(); }}>Download PNG</button>
          <a className="btn alt" target="_blank" rel="noreferrer" href={`https://x.com/intent/post?text=${encodeURIComponent(shareText)}`}>Share on 𝕏</a>
          <button className="btn ghost" onClick={() => navigator.clipboard?.writeText(shareText)}>Copy post</button>
          <a className="btn ghost" href={itemUrl(token.id)} target="_blank" rel="noreferrer">View / buy on OpenSea ↗</a>
        </div>
      </div>
    </div>}
  </section>;
}
function drawCard(cv: HTMLCanvasElement, token: any) {
  const ctx = cv.getContext("2d")!; const W = 1080, H = 1350;
  const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, "#4c1d95"); g.addColorStop(0.6, "#7c3aed"); g.addColorStop(1, "#db2777");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#ffd166"; ctx.font = "900 64px system-ui"; ctx.textAlign = "center";
  ctx.fillText("🏰 CHIBI REALM", W / 2, 110);
  const finish = () => {
    ctx.fillStyle = "#fff"; ctx.font = "950 84px system-ui"; ctx.fillText(`#${token.id}`, W / 2, 1090);
    ctx.font = "700 40px system-ui"; ctx.fillStyle = "#e9d5ff";
    const lines = (token.traits || []).slice(0, 4).map((t: any) => `${t.type}: ${t.value}`);
    lines.forEach((l: string, i: number) => ctx.fillText(l, W / 2, 1150 + i * 48));
    ctx.font = "800 34px system-ui"; ctx.fillStyle = "#ffd166"; ctx.fillText("@chibirealm · Robinhood Chain", W / 2, 1320);
  };
  if (token.image) {
    const img = new Image(); img.crossOrigin = "anonymous";
    img.onload = () => { ctx.save(); ctx.beginPath(); (ctx as any).roundRect(90, 150, 900, 860, 48); ctx.clip(); ctx.drawImage(img, 90, 150, 900, 860); ctx.restore(); finish(); };
    img.onerror = finish; img.src = token.image;
  } else finish();
}

function Census({ census, listings, onBuy }: any) {
  const [q, setQ] = useState(""); const [trait, setTrait] = useState("");
  const tokens: any[] = census?.tokens || [];
  const rarest = useMemo(() => [...tokens].sort((a, b) => a.rank - b.rank).slice(0, 10), [tokens]);
  const filtered = useMemo(() => tokens.filter((t) =>
    (!q || String(t.id) === q.replace("#", "")) &&
    (!trait || t.traits.some((tr: any) => `${tr.type}: ${tr.value}` === trait))).slice(0, 60), [tokens, q, trait]);
  const traitOptions = useMemo(() => Object.entries(census?.traitCounts || {}).flatMap(([type, vals]: any) =>
    Object.entries(vals).map(([v, c]: any) => ({ label: `${type}: ${v} (${c})`, value: `${type}: ${v}` }))), [census]);
  const listingOf = (id: number) => listings.find((l: any) => l.tokenId === id);
  const tile = (t: any) => { const l = listingOf(t.id); return (
    <div className="card" key={t.id}>{t.image && <img src={t.image} alt={`Chibi Realm #${t.id}`} loading="lazy" />}
      <b>#{t.id}</b> <span className="muted">rank #{t.rank}</span>
      <div>{t.traits.slice(0, 3).map((tr: any) => <span className="tag" key={tr.type}>{tr.value}</span>)}</div>
      <div className="row" style={{ marginTop: 8 }}>
        {l ? <button className="btn" onClick={() => onBuy(l)}>Buy {fmt(l.price, 7)} ETH</button>
          : <a className="btn ghost" href={itemUrl(t.id)} target="_blank" rel="noreferrer">OpenSea ↗</a>}
      </div></div>); };
  return <section id="census"><h2>📜 Realm Census</h2>
    <p className="sub">{census ? `All ${census.indexed} of 1,111 Chibis indexed with real traits and rarity ranks — including five One-of-One pieces.` : "Indexing all 1,111 Chibis…"}</p>
    {rarest.length > 0 && <><h3>👑 Rarest pieces</h3><div className="grid">{rarest.map(tile)}</div></>}
    <div className="row" style={{ margin: "18px 0" }}>
      <input aria-label="Search token" placeholder="Search token #…" value={q} onChange={(e) => setQ(e.target.value)} />
      <select aria-label="Filter by trait" value={trait} onChange={(e) => setTrait(e.target.value)}>
        <option value="">All traits</option>{traitOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <span className="muted">{filtered.length} shown</span>
    </div>
    <div className="grid">{filtered.map(tile)}</div>
  </section>;
}

function Hub({ hub, account, floor, onBuy, reload }: any) {
  const [budget, setBudget] = useState("0.01"); const [market, setMarket] = useState<any>(null); const [msg, setMsg] = useState("");
  const isOwner = account && hub.address?.toLowerCase() === account.toLowerCase();
  useEffect(() => {
    if (!hub.tokens?.length) return;
    post("/api/holder-market", { tokenIds: hub.tokens.map((t: any) => t.id) }).then((m) => { if (m.status === "ready") setMarket(m); });
  }, [hub]);
  async function accept(token: any, offer: any) {
    if (!confirm(`Accept offer of ${offer.amount} ${offer.currency} for Chibi #${token.id}?\nMarketplace fee 6%, creator royalty 0% — estimated net ${(offer.amount * 0.94).toFixed(7)} ${offer.currency}.`)) return;
    setMsg("Revalidating offer with OpenSea…");
    const p = await post("/api/prepare-accept", { tokenId: token.id, orderHash: offer.orderHash, protocolAddress: offer.protocolAddress, seller: account });
    if (p.status !== "ready") { setMsg(p.error || "Could not prepare acceptance."); return; }
    try { const hash = await sendTx(account, p.transaction); setMsg(`Offer accepted — tx ${hash}`); reload(); }
    catch (e: any) { setMsg(e?.message || "Transaction rejected."); }
  }
  async function list(token: any) {
    const priceStr = prompt(`List Chibi #${token.id} for how many ETH? (floor ${floor ? fmt(floor, 7) : "—"})`);
    if (!priceStr) return; const price = Number(priceStr);
    if (!(price > 0)) { setMsg("Enter a positive price."); return; }
    if (floor && price < floor / 2 && !confirm(`That's below half the floor (${fmt(floor, 7)} ETH). List anyway at ${price} ETH?`)) return;
    const days = Number(prompt("Duration in days: 1, 7 or 30", "7") || 7);
    setMsg("Preparing listing…");
    const p = await post("/api/prepare-listing", { tokenId: token.id, seller: account, priceEth: price, days });
    if (p.status !== "ready") { setMsg(p.error || "Could not prepare listing."); return; }
    if (!confirm(`List #${token.id} at ${p.price} ETH for ${p.days} days?\nFee ${fmt(p.feeEth, 7)} ETH (6%), royalty 0%, you receive ${fmt(p.netEth, 7)} ETH if sold.`)) return;
    try {
      if (p.approvalTx) { setMsg("Approve the marketplace in your wallet first…"); await sendTx(account, p.approvalTx); }
      await ensureChain();
      const { signTypedData } = await import("viem/actions").catch(() => ({} as any));
      const signature = await window.ethereum.request({ method: "eth_signTypedData_v4", params: [account, JSON.stringify(seaportTypedData(p.protocolAddress, p.parameters))] });
      const s = await post("/api/submit-listing", { parameters: p.parameters, signature, protocolAddress: p.protocolAddress });
      setMsg(s.status === "ready" ? `Listed #${token.id} at ${p.price} ETH 🎉` : (s.error || "Listing submission failed."));
      reload();
    } catch (e: any) { setMsg(e?.message || "Listing cancelled."); }
  }
  async function cancel(token: any, listing: any) {
    if (!confirm(`Cancel listing of #${token.id} at ${fmt(listing.price, 7)} ETH? This is an on-chain transaction (gas applies).`)) return;
    setMsg("Preparing cancellation…");
    try {
      // Seaport cancel(OrderComponents[]) — fetch order components via OpenSea listing lookup is
      // not exposed publicly, so direct the holder to cancel on OpenSea if unavailable.
      setMsg("To cancel, open the item on OpenSea and cancel there — then relist here at the new price.");
      window.open(itemUrl(token.id), "_blank");
    } catch (e: any) { setMsg(e?.message || "Cancel failed."); }
  }
  const sweep = floor ? Math.floor(Number(budget || 0) / floor) : 0;
  return <div style={{ marginTop: 16 }}>
    <div className="stats">
      <div className="stat"><b>{hub.count}</b><span>Chibis held</span></div>
      <div className="stat"><b>{tier(hub.count)}</b><span>Holder tier</span></div>
      <div className="stat"><b>{floor ? `${fmt(hub.count * floor, 7)} ETH` : "—"}</b><span>Est. floor value (estimate)</span></div>
      <div className="stat"><b>{hub.ethBalance !== null && hub.ethBalance !== undefined ? `${fmt(hub.ethBalance, 5)} ETH` : "—"}</b><span>Wallet balance</span></div>
    </div>
    {!isOwner && <p className="muted">Read-only preview — connect this wallet to buy, accept offers or list.</p>}
    {hub.count === 0 && <div className="card"><p>No Chibis in this wallet yet.</p><a className="btn" href="#floor">Shop the floor</a></div>}
    <div className="row" style={{ margin: "12px 0" }}>
      <label>Sweep helper: <input aria-label="Sweep budget ETH" value={budget} onChange={(e) => setBudget(e.target.value)} style={{ width: 110 }} /> ETH</label>
      <span>≈ <b>{sweep}</b> floor Chibis (before gas)</span>
      <a className="btn alt" target="_blank" rel="noreferrer" href={`https://x.com/intent/post?text=${encodeURIComponent(`I hold ${hub.count} Chibis in the realm 🏰 ${tier(hub.count)} status. @chibirealm ${OS}`)}`}>Share on 𝕏</a>
    </div>
    {msg && <p role="status">{msg}</p>}
    {market?.collectionOffer && <p>Best collection-wide offer: <b>{market.collectionOffer.amount} {market.collectionOffer.currency}</b></p>}
    <div className="grid">{hub.tokens.map((t: any) => {
      const m = market?.perToken?.[t.id];
      return <div className="card" key={t.id}>
        {t.image && <img src={t.image} alt={`Chibi Realm #${t.id}`} loading="lazy" />}
        <b>#{t.id}</b>{t.rank ? <span className="muted"> · rank #{t.rank}</span> : null}
        <div>{(t.traits || []).slice(0, 3).map((tr: any) => <span className="tag" key={tr.type}>{tr.value}</span>)}</div>
        {m?.listing && <p className="muted">Listed at {fmt(m.listing.price, 7)} ETH</p>}
        {m?.bestOffer && <p>Best offer: <b>{m.bestOffer.amount} {m.bestOffer.currency}</b></p>}
        <div className="row" style={{ marginTop: 8 }}>
          <a className="btn ghost" href="#card">Realm Card</a>
          <a className="btn ghost" href={itemUrl(t.id)} target="_blank" rel="noreferrer">OpenSea ↗</a>
          {isOwner && m?.bestOffer && <button className="btn" onClick={() => accept(t, m.bestOffer)}>Accept offer</button>}
          {isOwner && !m?.listing && <button className="btn alt" onClick={() => list(t)}>List for sale</button>}
          {isOwner && m?.listing && <><button className="btn alt" onClick={() => cancel(t, m.listing)}>Change price</button>
            <button className="btn ghost" onClick={() => cancel(t, m.listing)}>Cancel listing</button></>}
        </div>
      </div>;
    })}</div>
  </div>;
}
function seaportTypedData(protocolAddress: string, p: any) {
  const item = [
    { name: "itemType", type: "uint8" }, { name: "token", type: "address" },
    { name: "identifierOrCriteria", type: "uint256" }, { name: "startAmount", type: "uint256" }, { name: "endAmount", type: "uint256" }];
  return {
    types: {
      EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }],
      OrderComponents: [
        { name: "offerer", type: "address" }, { name: "zone", type: "address" },
        { name: "offer", type: "OfferItem[]" }, { name: "consideration", type: "ConsiderationItem[]" },
        { name: "orderType", type: "uint8" }, { name: "startTime", type: "uint256" }, { name: "endTime", type: "uint256" },
        { name: "zoneHash", type: "bytes32" }, { name: "salt", type: "uint256" }, { name: "conduitKey", type: "bytes32" }, { name: "counter", type: "uint256" }],
      OfferItem: item,
      ConsiderationItem: [...item, { name: "recipient", type: "address" }],
    },
    primaryType: "OrderComponents",
    domain: { name: "Seaport", version: "1.6", chainId: 4663, verifyingContract: protocolAddress },
    message: p,
  };
}

function Drops({ hub, account, connect }: any) {
  const [data, setData] = useState<any>(null); const [q, setQ] = useState(""); const [chainF, setChainF] = useState(""); const [msg, setMsg] = useState("");
  const address = hub?.address;
  useEffect(() => { if (address) api(`/api/drops?address=${address}`).then(setData); }, [address]);
  const drops = (data?.drops || []).filter((d: any) =>
    (!q || (d.name || "").toLowerCase().includes(q.toLowerCase())) && (!chainF || d.chain === chainF))
    .sort((a: any, b: any) => Date.parse(a.stages?.[0]?.start || 0) - Date.parse(b.stages?.[0]?.start || 0));
  const chains = [...new Set((data?.drops || []).map((d: any) => d.chain).filter(Boolean))];
  return <section id="drops"><h2>🚀 Upcoming Drops explorer</h2>
    <p className="sub">Other collections launching on OpenSea — unlocked for wallets holding 3+ Chibis.</p>
    {!address && <div className="card"><p>Connect or preview a wallet in My Realm to check your access.</p>
      {!account && <button className="btn alt" onClick={connect}>Connect wallet</button>}</div>}
    {data?.status === "locked" && <div className="card">
      <p><b>{data.count} / 3 Chibis</b> — hold {3 - data.count} more to unlock the drops explorer.</p>
      <div style={{ background: "#1b0f33", borderRadius: 999, height: 14 }}><div style={{ width: `${(data.count / 3) * 100}%`, background: "#ffd166", height: 14, borderRadius: 999 }} /></div>
      <p><a className="btn" href="#floor">Shop the floor</a></p></div>}
    {data?.status === "unavailable" && <p className="muted">You're unlocked, but OpenSea's drops feed is unavailable right now. Check back soon.</p>}
    {data?.status === "ready" && <>
      <div className="row" style={{ marginBottom: 14 }}>
        <input aria-label="Search drops" placeholder="Search collections…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Filter chain" value={chainF} onChange={(e) => setChainF(e.target.value)}>
          <option value="">All chains</option>{chains.map((c: any) => <option key={c} value={c}>{c}</option>)}
        </select><span className="muted">Sorted by start time</span>
      </div>
      {drops.length === 0 ? <p className="muted">No upcoming drops returned by OpenSea right now — check back soon.</p> :
        <div className="grid">{drops.map((d: any) => <div className="card" key={d.slug}>
          {d.image && <img src={d.image} alt="" loading="lazy" />}
          <b>{d.name}</b><div className="muted">{d.chain}</div>
          {(d.stages || []).map((s: any, i: number) => <div key={i} className="muted">
            <span className="tag">{s.label || "Stage"}</span>
            {s.start && <> starts {new Date(s.start).toLocaleString()}</>}
            {s.price !== null && s.price !== undefined && <> · {s.price} {s.currency}</>}
            {s.maxPerWallet && <> · max {s.maxPerWallet}/wallet</>}
            {/public/i.test(s.label || "") ? <div>✅ Public stage — eligible</div>
              : <div>{account ? "Allowlist stage — sign in with your wallet on OpenSea to check eligibility." : "Allowlist stage — connect & sign to check eligibility (preview can't confirm)."}</div>}
          </div>)}
          <a className="btn" href={d.url} target="_blank" rel="noreferrer">Mint / view on OpenSea ↗</a>
        </div>)}</div>}
    </>}
    {msg && <p>{msg}</p>}
  </section>;
}

function HoldersChat({ hub, account, connect }: any) {
  const [msg, setMsg] = useState(""); const [join, setJoin] = useState("");
  async function verify() {
    if (!account) { connect(); return; }
    setMsg("Requesting verification challenge…");
    const c = await post("/api/holders-chat", { action: "challenge", address: account });
    if (c.status !== "ready") { setMsg(c.error || "Could not start verification."); return; }
    try {
      const signature = await window.ethereum.request({ method: "personal_sign", params: [c.message, account] });
      const v = await post("/api/holders-chat", { action: "verify", nonce: c.nonce, signature });
      if (v.status === "ready") { setJoin(v.joinUrl); setMsg(`Verified holder (${v.count} Chibi${v.count > 1 ? "s" : ""}) 🎉`); }
      else if (v.status === "not-holder") setMsg("This wallet holds no Chibis yet — grab one from the floor to join.");
      else setMsg(v.error || "Verification failed.");
    } catch (e: any) { setMsg(e?.message || "Signature rejected."); }
  }
  return <section><h2>💬 Holders Chat</h2>
    <p className="sub">For 1+ Chibi holders. Sign a free message (no gas, no approval, cannot move funds); we verify your holding on-chain, then reveal the request-to-join link. Chat admins approve requests on 𝕏.</p>
    <div className="card">
      {hub && hub.count >= 1 && !account && <p className="muted">This preview wallet qualifies — connect it and sign to reveal the join link.</p>}
      {!join && <button className="btn alt" onClick={verify}>{account ? "Verify & reveal join link" : "Connect wallet"}</button>}
      {join && <a className="btn" href={join} target="_blank" rel="noreferrer">Request to join holders chat ↗</a>}
      {msg && <p role="status">{msg}</p>}
    </div></section>;
}

function BuyModal({ listing, account, connect, close, done }: any) {
  const [state, setState] = useState("confirm"); const [msg, setMsg] = useState("");
  async function buy() {
    if (!account) { connect(); return; }
    setState("preparing"); setMsg("Revalidating exact order & price with OpenSea…");
    const p = await post("/api/prepare-purchase", { tokenId: listing.tokenId, buyer: account });
    if (p.status !== "ready") { setState("error"); setMsg(p.error || "This listing is no longer available."); return; }
    if (Math.abs(p.price - listing.price) > 1e-12 && !confirm(`Price changed to ${p.price} ETH. Continue?`)) { setState("confirm"); return; }
    setState("signing"); setMsg("Confirm the transaction in your wallet…");
    try {
      const hash = await sendTx(account, p.transaction);
      setState("done"); setMsg(`Purchase sent! Tx ${hash}`); done();
    } catch (e: any) { setState("error"); setMsg(e?.message || "Transaction rejected."); }
  }
  return <div className="modal" role="dialog" aria-modal="true" aria-label={`Buy Chibi ${listing.tokenId}`}>
    <div className="box">
      <h3>Buy Chibi Realm #{listing.tokenId}</h3>
      {listing.image && <img src={listing.image} alt={`Chibi Realm #${listing.tokenId}`} />}
      <p>Exact token: <b>#{listing.tokenId}</b><br />Price: <b>{fmt(listing.price, 7)} ETH</b> (+ gas on Robinhood Chain)</p>
      {msg && <p role="status">{msg}</p>}
      <div className="row">
        {state !== "done" && <button className="btn" disabled={state === "preparing" || state === "signing"} onClick={buy}>
          {account ? `Confirm & buy #${listing.tokenId}` : "Connect wallet to buy"}</button>}
        <a className="btn ghost" href={itemUrl(listing.tokenId)} target="_blank" rel="noreferrer">Buy on OpenSea instead ↗</a>
        <button className="btn ghost" onClick={close}>Close</button>
      </div>
    </div></div>;
}
