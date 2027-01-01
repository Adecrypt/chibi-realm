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
// ---- EIP-6963 multi-wallet discovery ----
// The wallet the user picked in the picker; every wallet action goes through it.
type WalletOption = { uuid: string; name: string; icon?: string; rdns?: string; provider: any };
let activeProvider: any = null;
const getProvider = () => activeProvider || (typeof window !== "undefined" ? window.ethereum : null);
function requestWallets() { window.dispatchEvent(new Event("eip6963:requestProvider")); }

function walletRequest(eth: any, args: any, ms = 90000) {
  return Promise.race([eth.request(args),
    new Promise((_, rej) => setTimeout(() => rej(new Error("Wallet didn't respond — open your wallet app, check for a pending request, then try again.")), ms))]);
}
async function ensureChain() {
  // Only called right before a transaction/signature that needs Robinhood Chain —
  // never on connect (auto chain-switch prompts are a scam-flag trigger).
  const eth = getProvider(); if (!eth) throw new Error("No wallet connected. Connect a wallet first, or paste an address to preview.");
  const current = await walletRequest(eth, { method: "eth_chainId" }, 15000).catch(() => null);
  if (current && parseInt(current, 16) === 4663) return;
  try { await walletRequest(eth, { method: "wallet_switchEthereumChain", params: [{ chainId: "0x1237" }] }, 60000); }
  catch (e: any) {
    if (e?.code === 4902) {
      await walletRequest(eth, { method: "wallet_addEthereumChain", params: [{ chainId: "0x1237", chainName: "Robinhood Chain", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://rpc.mainnet.chain.robinhood.com"], blockExplorerUrls: ["https://robinhoodchain.blockscout.com"] }] }, 60000);
      await walletRequest(eth, { method: "wallet_switchEthereumChain", params: [{ chainId: "0x1237" }] }, 60000).catch(() => {});
    } else throw e;
  }
}
async function sendTx(from: string, tx: { to: string; value: string; data: string }) {
  await ensureChain();
  const value = "0x" + BigInt(tx.value || "0").toString(16);
  return walletRequest(getProvider(), { method: "eth_sendTransaction", params: [{ from, to: tx.to, value, data: tx.data }] });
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
  const [wallets, setWallets] = useState<WalletOption[]>([]);
  const [picker, setPicker] = useState(false);
  const [walletName, setWalletName] = useState("");
  const [connecting, setConnecting] = useState("");
  useEffect(() => {
    const onAnnounce = (e: any) => {
      const d = e.detail; if (!d?.info || !d?.provider) return;
      setWallets((prev) => prev.some((w) => w.uuid === d.info.uuid || (d.info.rdns && w.rdns === d.info.rdns))
        ? prev : [...prev, { uuid: d.info.uuid, name: d.info.name, icon: d.info.icon, rdns: d.info.rdns, provider: d.provider }]);
    };
    window.addEventListener("eip6963:announceProvider", onAnnounce);
    requestWallets();
    return () => window.removeEventListener("eip6963:announceProvider", onAnnounce);
  }, []);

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

  // Connect = open the picker showing every wallet found in this browser.
  function connect() { requestWallets(); setPicker(true); }
  async function connectWith(w: WalletOption) {
    setConnecting(w.uuid);
    try {
      // ONLY eth_requestAccounts here. No chain switch/add on connect —
      // that happens later, only if a transaction needs Robinhood Chain.
      const accs = await w.provider.request({ method: "eth_requestAccounts" });
      if (!accs?.[0]) throw new Error("No account returned by wallet.");
      activeProvider = w.provider;
      setWalletName(w.name);
      setAccount(accs[0]);
      setPicker(false);
      w.provider.on?.("accountsChanged", (a: string[]) => {
        if (a?.[0]) setAccount(a[0]);
        else { activeProvider = null; setAccount(null); setHub(null); setWalletName(""); }
      });
    } catch (e: any) { setNotice(e?.message || "Connection rejected."); }
    finally { setConnecting(""); }
  }
  function disconnect() { activeProvider = null; setAccount(null); setHub(null); setWalletName(""); }
  // Fallback for browsers/wallets without EIP-6963 announcements.
  const walletOptions: WalletOption[] = wallets.length > 0 ? wallets
    : (typeof window !== "undefined" && window.ethereum
      ? [{ uuid: "injected", name: "Browser wallet", provider: window.ethereum }] : []);
  const viewing = account || (hub?.address as string | undefined);
  const floor = stats?.floor ?? listings[0]?.price ?? null;

  return (
    <>
      <nav><div className="in">
        <a className="brand" href="#top">{stats?.image ? <img className="brand-logo" src={stats.image} alt="" /> : "🏰"} Chibi Realm</a>
        <span style={{ flex: 1 }} />
        <a href="#hub">My Realm</a><a href="#census">Census</a><a href="#activity">Activity</a>
        <a href="#gallery">Gallery</a><a href="#card">Realm Card</a><a href="#faq">FAQ</a>
        <a className="x-circle" href="https://x.com/chibirealm" target="_blank" rel="noreferrer" aria-label="Chibi Realm on X">𝕏</a>
        {account ? <button className="btn ghost" onClick={disconnect}>{walletName ? `${walletName} · ` : ""}{short(account)} · Disconnect</button>
          : <button className="btn pink" onClick={connect}>👛 Connect</button>}
        <a className="btn" href={OS} target="_blank" rel="noreferrer">Buy on OpenSea</a>
      </div></nav>

      <div className="wrap" id="top">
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
        <ArtMarquee census={census} />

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

        <GiantWord word="CHIBI CHIBI CHIBI" />
        <ChibiOfDay census={census} listings={listings} onBuy={setBuy} />
        <RealmCard census={census} />
        <Census census={census} listings={listings} onBuy={setBuy} />

        <ArtMarquee census={census} reverse />
        <GiantWord word="REALM REALM REALM" />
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

        <section id="royalty">
          <h2>👑 Royalty board</h2>
          <p className="sub">Top holders, read directly on-chain.{royalty ? ` ${royalty.totalHolders} holders in total.` : ""}</p>
          {royalty ? <table><thead><tr><th>#</th><th>Wallet</th><th>Chibis</th><th>Tier</th></tr></thead>
            <tbody>{royalty.top.map((r: any, i: number) => <tr key={r.address}><td>{i + 1}</td><td>{short(r.address)}</td><td>{r.count}</td><td><span className="tag">{tier(r.count)}</span></td></tr>)}</tbody></table>
            : <p className="muted">Loading holders from chain…</p>}
        </section>

        <section id="energy">
          <h2 className="big-h">Small supply. Big realm energy.</h2>
          <p className="sub big-sub">No roadmap promises, no hype maths — just the numbers and the art.</p>
          <div className="info-grid">
            <div className="info-card"><div className="info-emoji">🔒</div>
              <h3>The mint is closed</h3>
              <p>All 1,111 pieces already exist on Robinhood Chain. No new supply is coming to dilute the realm — secondary is the only door in.</p></div>
            <div className="info-card"><div className="info-emoji">💎</div>
              <h3>A real holder community</h3>
              <p>{stats?.owners ?? "889"} unique owners already call the realm home. Connect your wallet in the hub to see your tier and what you're eligible for next.</p></div>
            <div className="info-card"><div className="info-emoji">🎨</div>
              <h3>PFP-ready art</h3>
              <p>Bold flat colour, sleepy expressions, ridiculous outfits. A Chibi Realm piece reads instantly as a profile picture — recognisable at any size.</p></div>
          </div>

          <h2 className="big-h" style={{ marginTop: 56 }}>Yours in three steps</h2>
          <p className="sub big-sub">New to Robinhood Chain? It's quicker than it sounds.</p>
          <div className="info-grid">
            <div className="info-card"><div className="step-num">1</div>
              <h3>Get ETH on Robinhood Chain</h3>
              <p>Set up a wallet that supports Robinhood Chain and fund it with a little ETH — the floor is currently {floor ? fmt(floor, 7) : "0.0004786"} ETH.</p></div>
            <div className="info-card"><div className="step-num">2</div>
              <h3>Connect &amp; shop the floor</h3>
              <p>Connect your wallet in the My Realm hub and buy the cheapest listed Chibis right on this site — the exact order and price are re-checked with OpenSea before your wallet signs — or head to the official collection on OpenSea. Always double-check you're on the real collection page before buying there.</p></div>
            <div className="info-card"><div className="step-num">3</div>
              <h3>Pick your chibi — hold 3+ to unlock drops</h3>
              <p>Find the face that speaks to you and make it yours. Holding 3+ Chibis unlocks the Upcoming Drops explorer: other collections launching on OpenSea, stage countdowns, and whether your wallet is eligible for each stage. Holders can also accept offers and list Chibis for sale right in the hub. Then make your Realm Card and come say hi on X.</p></div>
          </div>
          <div style={{ textAlign: "center", marginTop: 28 }}>
            <a className="btn big-btn" href={OS} target="_blank" rel="noreferrer">Start on OpenSea →</a>
          </div>
        </section>

        <section id="faq">
          <h2 className="big-h">FAQ</h2>
          <div className="faq-list">
            <details><summary>What does one cost?</summary>
              <p>The floor is currently {floor ? fmt(floor, 7) : "—"} ETH{floor ? "" : " (loading live from OpenSea)"}. Prices move with the secondary market — the mint has ended, so every Chibi is bought from another holder, here or on OpenSea.</p></details>
            <details><summary>How does the Realm Card work?</summary>
              <p>Enter any token number from 1 to 1,111 and we'll pull its real artwork and traits straight from the collection, then turn it into a shareable Realm Card — realm, class and all. Download it, post it, flex it. Realm &amp; class are assigned by the Realm Card from the chibi's traits — a site feature, not an on-chain trait.</p></details>
            <details><summary>What is the Realm Census and how is rarity worked out?</summary>
              <p>The Census indexes all 1,111 Chibis with their real traits. Rarity is scored from trait frequency across the whole collection — the rarer your combination, the higher your rank. There are five One-of-One pieces, and they top the rarest shelf.</p></details>
            <details><summary>What is the Chibi of the Day?</summary>
              <p>One featured Chibi, the same for every visitor, rotating at UTC midnight — with its real artwork, traits, rarity rank and listing price if it's for sale.</p></details>
            <details><summary>Where do realm activity and the royalty board come from?</summary>
              <p>Activity is real recent sales, listings and offers from OpenSea. The royalty board reads holders directly on-chain — no estimates, no invented numbers.</p></details>
            <details><summary>Is signing safe?</summary>
              <p>Verification signatures are free messages — no gas, no approval, they cannot move funds. Purchases, offer acceptances and listings always show the exact token and price before you sign. This site will never ask for your seed phrase.</p></details>
            <details><summary>Where do I follow updates?</summary>
              <p>On X at <a href="https://x.com/chibirealm" target="_blank" rel="noreferrer">@chibirealm</a> — and holders can verify their wallet here to request access to the holders chat.</p></details>
          </div>
        </section>

        <section className="final-cta">
          <h2>Your chibi is waiting in the realm.</h2>
          <p>Join {stats?.owners ?? "889"} owners, connect your wallet to meet your Chibis, and make your Realm Card for the timeline.</p>
          <div className="row" style={{ justifyContent: "center" }}>
            <a className="btn big-btn" href={OS} target="_blank" rel="noreferrer">🛒 Buy on OpenSea</a>
            <a className="btn white big-btn" href="#hub">👛 Open My Realm</a>
            <a className="btn ghost big-btn" href="https://x.com/chibirealm" target="_blank" rel="noreferrer">𝕏 Follow @chibirealm</a>
          </div>
        </section>

        <footer className="site-footer">
          <div className="footer-links">
            <b>Chibi Realm</b>
            <a href="#hub">My Realm</a><a href="#holders-chat">Holders Chat</a><a href="#chibi-of-the-day">Chibi of the Day</a>
            <a href="#activity">Activity</a><a href="#census">Census</a><a href="#royalty">Royalty Board</a>
            <a href="#gallery">Gallery</a><a href="#card">Realm Card</a><a href="#energy">How to collect</a>
            <a href="#faq">FAQ</a>
            <a href="https://x.com/chibirealm" target="_blank" rel="noreferrer">𝕏 @chibirealm</a>
            <a href={OS} target="_blank" rel="noreferrer">OpenSea</a>
          </div>
          <p className="muted">Stats refresh from OpenSea every 15 minutes. Not financial advice — collect art you love.</p>
          <p className="muted">Contract {CONTRACT} · Robinhood Chain (4663)</p>
        </footer>
      </div>

      <div className="sticky-buy"><span><b>{floor ? `${fmt(floor, 7)} ETH` : "—"}</b> floor</span><a className="btn" href="#floor">Buy a Chibi</a></div>
      {picker && <WalletPicker wallets={walletOptions} connecting={connecting} onPick={connectWith} close={() => setPicker(false)} />}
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
  return <section id="chibi-of-the-day"><h2>🌟 Chibi of the Day</h2>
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

const traitOf = (token: any, type: string) => token?.traits?.find((t: any) => t.type.toLowerCase() === type.toLowerCase())?.value;
function realmOf(token: any) {
  const bg = String(traitOf(token, "Background") || "").toLowerCase();
  const map: [RegExp, string][] = [
    [/gold/, "Gilded Realm"], [/purple|violet|lavender/, "Violet Realm"], [/pink|rose|blossom/, "Blossom Realm"],
    [/blue|azure|sky|ocean/, "Azure Realm"], [/green|mint|jade/, "Verdant Realm"], [/red|crimson|ruby/, "Ember Realm"],
    [/black|midnight|dark/, "Midnight Realm"], [/white|pearl|cream/, "Pearl Realm"], [/orange|amber|peach/, "Amber Realm"],
    [/yellow|solar|lemon/, "Solar Realm"], [/grey|gray|silver/, "Silver Realm"], [/brown|tan|beige/, "Dune Realm"],
  ];
  for (const [re, name] of map) if (re.test(bg)) return name;
  const raw = traitOf(token, "Background");
  return raw ? `${raw} Realm` : "Dream Realm";
}
function classOf(token: any) {
  const outfit = String(traitOf(token, "Outfit") || "").toLowerCase();
  const map: [RegExp, string][] = [
    [/hoodie|street|skater/, "Street Chibi"], [/suit|tux|blazer/, "Boss Chibi"], [/dress|gown|princess/, "Royal Chibi"],
    [/armor|armour|knight/, "Knight Chibi"], [/kimono|ronin|samurai/, "Ronin Chibi"], [/pajama|pyjama|sleep/, "Sleepy Chibi"],
    [/uniform|school/, "Scholar Chibi"], [/jacket|leather|biker/, "Rebel Chibi"], [/sweater|knit|cosy|cozy/, "Cosy Chibi"],
    [/shirt|tee/, "Chill Chibi"], [/robe|wizard|mage/, "Mystic Chibi"], [/sport|jersey|track/, "Sporty Chibi"],
  ];
  for (const [re, name] of map) if (re.test(outfit)) return name;
  const raw = traitOf(token, "Outfit");
  return raw ? `${raw} Chibi` : "Realm Chibi";
}
const cardPills = (token: any): string[] => {
  const wanted = ["Outfit", "Head", "Hair", "Background"];
  const pills = wanted.map((type) => { const v = traitOf(token, type); return v ? `${type}: ${v}` : null; }).filter(Boolean) as string[];
  return pills.length ? pills : (token?.traits || []).slice(0, 4).map((t: any) => `${t.type}: ${t.value}`);
};

function RealmCard({ census }: any) {
  const [id, setId] = useState("458"); const [token, setToken] = useState<any>(null); const [msg, setMsg] = useState("");
  const [copied, setCopied] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const load = useCallback(async (n: number) => {
    if (!Number.isInteger(n) || n < 1 || n > 1111) { setMsg("Enter a token number between 1 and 1,111."); return; }
    setMsg("Fetching real artwork & traits…");
    const t = census?.tokens?.find((x: any) => x.id === n);
    const data = t?.description ? t : ((await api(`/api/token/${n}`)).token || t);
    if (!data) { setMsg(`Couldn't load Chibi Realm #${n}. Try again.`); return; }
    setToken(data); setMsg("");
  }, [census]);
  useEffect(() => { load(458); }, [load]);
  useEffect(() => { if (token && canvasRef.current) drawCard(canvasRef.current, token); }, [token]);
  const realm = token ? realmOf(token) : ""; const klass = token ? classOf(token) : "";
  const type = token ? String(traitOf(token, "Type") || "Realm") : "Realm";
  const shareText = token ? `Meet my Chibi Realm #${token.id} 🏰 ${realm} · ${klass}. Realm Card made on the official site. @chibirealm ${OS}` : "";
  return <section id="card" className="realm-section">
    <span className="new-pill">🪪 New · Realm Card generator</span>
    <h2 className="big-h">Your chibi. Your Realm Card.</h2>
    <p className="sub big-sub" style={{ maxWidth: 760 }}>Enter any token number from 1 to 1,111 and we'll pull its real artwork and traits straight from the collection, then turn it into a shareable Realm Card — realm, class and all. Download it, post it, flex it.</p>
    <div className="card-layout">
      <div>
        <label className="field-label" htmlFor="realm-token">Chibi token number (1–1,111)</label>
        <div className="row">
          <input id="realm-token" className="token-input" inputMode="numeric" value={id}
            onChange={(e) => setId(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") load(Number(id)); }} />
          <button className="btn big-btn" onClick={() => load(Number(id))}>Make my card ✨</button>
        </div>
        <div className="row" style={{ marginTop: 14 }}>
          <b>Try:</b>
          {[164, 161, 116].map((n) => <button key={n} className="btn ghost pill-btn" onClick={() => { setId(String(n)); load(n); }}>#{n}</button>)}
          <button className="btn ghost pill-btn" onClick={() => { const n = 1 + Math.floor(Math.random() * 1111); setId(String(n)); load(n); }}>🎲 Random chibi</button>
        </div>
        {msg && <p className="muted" role="status">{msg}</p>}
        {token && <>
          <h3 className="token-name">Chibi Realm #{token.id}</h3>
          <div className="realm-class">{realm} · {klass}</div>
          {token.description && <p className="token-desc">{token.description}</p>}
          <div className="trait-chips">
            {token.traits.map((t: any) => (
              <span className="trait-chip" key={t.type}><small>{t.type.toUpperCase()}</small><b>{t.value}</b></span>
            ))}
          </div>
          <p className="disclaimer">Realm &amp; class are assigned by the Realm Card from this chibi's traits — a site feature, not an on-chain trait. Artwork and trait chips are the token's real metadata.</p>
          <div className="row">
            <button className="btn big-btn" onClick={() => { const a = document.createElement("a"); a.download = `chibi-realm-${token.id}-card.png`; a.href = canvasRef.current!.toDataURL("image/png"); a.click(); }}>⬇ Download PNG</button>
            <a className="btn ghost big-btn" target="_blank" rel="noreferrer" href={`https://x.com/intent/post?text=${encodeURIComponent(shareText)}`}>𝕏 Share on X</a>
            <button className="btn ghost big-btn" onClick={() => { navigator.clipboard?.writeText(shareText); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? "Copied ✓" : "Copy post text"}</button>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <a className="btn ghost big-btn" href={itemUrl(token.id)} target="_blank" rel="noreferrer">View this chibi on OpenSea ↗</a>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <a className="btn pink big-btn" href={OS} target="_blank" rel="noreferrer">Don't own one? Buy on OpenSea</a>
          </div>
        </>}
      </div>
      <div>
        {token ? (
          <div className="gold-card" aria-label={`Realm Card preview for token ${token.id}`}>
            <div className="gold-top"><span>CHIBI REALM · REALM CARD</span><span className="gold-badge">★ {type.toUpperCase()}</span></div>
            <div className="gold-name">Chibi Realm #{token.id}</div>
            <div className="gold-realm">{realm} · {klass}</div>
            <div className="gold-art">
              {token.image ? <img src={token.image} alt={`Chibi Realm #${token.id}`} /> : <div className="gold-art-empty">🐣</div>}
              <span className="gold-pill">#{token.id} of 1,111 · Robinhood Chain</span>
            </div>
            <div className="gold-pills">{cardPills(token).map((p) => <span key={p}>{p}</span>)}</div>
            <div className="gold-footer">@chibirealm · opensea.io/collection/chibi-realm-</div>
          </div>
        ) : <div className="gold-card gold-loading">Making your card…</div>}
        <canvas ref={canvasRef} width={1080} height={1350} style={{ display: "none" }} aria-hidden="true" />
      </div>
    </div>
  </section>;
}
function drawCard(cv: HTMLCanvasElement, token: any) {
  const ctx = cv.getContext("2d")!; const W = 1080, H = 1350;
  const realm = realmOf(token), klass = classOf(token);
  const type = String(traitOf(token, "Type") || "Realm").toUpperCase();
  const rr = (x: number, y: number, w: number, h: number, r: number) => { ctx.beginPath(); (ctx as any).roundRect(x, y, w, h, r); };
  // gold gradient card, matching the on-page preview
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, "#8a5a12"); g.addColorStop(0.35, "#c98a1b"); g.addColorStop(0.7, "#a86e0e"); g.addColorStop(1, "#7a4d08");
  rr(8, 8, W - 16, H - 16, 56); ctx.fillStyle = g; ctx.fill();
  ctx.lineWidth = 6; ctx.strokeStyle = "#ffd166"; ctx.stroke();
  rr(34, 34, W - 68, H - 68, 42); ctx.lineWidth = 3; ctx.strokeStyle = "rgba(255,209,102,.65)"; ctx.stroke();
  ctx.textAlign = "left"; ctx.fillStyle = "#fff7e0";
  ctx.font = "800 30px system-ui"; ctx.fillText("CHIBI REALM · REALM CARD", 72, 104);
  // ★ TYPE badge
  ctx.font = "900 28px system-ui";
  const badge = `★ ${type}`; const bw = ctx.measureText(badge).width + 44;
  rr(W - 72 - bw, 64, bw, 52, 26); ctx.fillStyle = "#ffd166"; ctx.fill();
  ctx.fillStyle = "#4a2c04"; ctx.textAlign = "center"; ctx.fillText(badge, W - 72 - bw / 2, 100);
  ctx.textAlign = "left"; ctx.fillStyle = "#ffffff";
  ctx.font = "950 76px system-ui"; ctx.fillText(`Chibi Realm #${token.id}`, 72, 196);
  ctx.font = "800 40px system-ui"; ctx.fillStyle = "#ffd166"; ctx.fillText(`${realm} · ${klass}`, 72, 252);
  const finish = () => {
    // trait pills
    ctx.font = "700 30px system-ui";
    let x = 72, y = 1130;
    for (const p of cardPills(token)) {
      const w = ctx.measureText(p).width + 40;
      if (x + w > W - 72) { x = 72; y += 64; }
      rr(x, y - 38, w, 52, 26); ctx.fillStyle = "rgba(255,255,255,.16)"; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = "rgba(255,209,102,.8)"; ctx.stroke();
      ctx.fillStyle = "#fff7e0"; ctx.textAlign = "left"; ctx.fillText(p, x + 20, y);
      x += w + 14;
    }
    ctx.textAlign = "center"; ctx.font = "700 31px system-ui"; ctx.fillStyle = "#ffe9b8";
    ctx.fillText("@chibirealm · opensea.io/collection/chibi-realm-", W / 2, 1306);
  };
  const artBox = () => {
    // pill over artwork
    ctx.font = "800 30px system-ui";
    const pill = `#${token.id} of 1,111 · Robinhood Chain`;
    const pw = ctx.measureText(pill).width + 44;
    rr(104, 1006, pw, 54, 27); ctx.fillStyle = "rgba(27,15,51,.92)"; ctx.fill();
    ctx.fillStyle = "#fff"; ctx.textAlign = "left"; ctx.fillText(pill, 126, 1043);
    finish();
  };
  if (token.image) {
    const img = new Image(); img.crossOrigin = "anonymous";
    img.onload = () => {
      ctx.save(); rr(72, 284, W - 144, 800, 36); ctx.clip();
      const s = Math.max((W - 144) / img.width, 800 / img.height);
      ctx.drawImage(img, 72 + ((W - 144) - img.width * s) / 2, 284 + (800 - img.height * s) / 2, img.width * s, img.height * s);
      ctx.restore();
      rr(72, 284, W - 144, 800, 36); ctx.lineWidth = 3; ctx.strokeStyle = "rgba(255,209,102,.85)"; ctx.stroke();
      artBox();
    };
    img.onerror = artBox; img.src = token.image;
  } else artBox();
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
  return <section id="census"><span id="gallery" /><h2>📜 Realm Census</h2>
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


function ArtMarquee({ census, reverse }: any) {
  const toks = (census?.tokens || []).filter((t: any) => t.image);
  if (toks.length < 12) return null;
  const picks = toks.filter((_: any, i: number) => i % 37 === 0).slice(0, 24);
  const row = [...picks, ...picks];
  return <div className={`marquee${reverse ? " rev" : ""}`} aria-hidden="true"><div className="marquee-track">
    {row.map((t: any, i: number) => <img key={i} src={t.image} alt="" loading="lazy" />)}
  </div></div>;
}
function GiantWord({ word }: any) {
  return <div className="giant-word" aria-hidden="true">{word}</div>;
}

function Hub({ hub, account, floor, onBuy, reload }: any) {
  const [budget, setBudget] = useState("0.01"); const [market, setMarket] = useState<any>(null); const [msg, setMsg] = useState("");
  const [sheet, setSheet] = useState<any>(null); const [priceIn, setPriceIn] = useState(""); const [daysIn, setDaysIn] = useState(7); const [busy, setBusy] = useState(false);
  const isOwner = account && hub.address?.toLowerCase() === account.toLowerCase();
  useEffect(() => {
    if (!hub.tokens?.length) return;
    post("/api/holder-market", { tokenIds: hub.tokens.map((t: any) => t.id) }).then((m) => { if (m.status === "ready") setMarket(m); });
  }, [hub]);
  async function doAccept(token: any, offer: any) {
    setBusy(true); setMsg("Revalidating offer with OpenSea…");
    const p = await Promise.race([post("/api/prepare-accept", { tokenId: token.id, orderHash: offer.orderHash, protocolAddress: offer.protocolAddress, seller: account }),
      new Promise((r) => setTimeout(() => r({ status: "timeout", error: "OpenSea took too long preparing this acceptance — try again." }), 45000))]) as any;
    if (p.status !== "ready") { setBusy(false); setSheet(null); setMsg(p.error || "Could not prepare acceptance."); return; }
    try { setMsg("Switching to Robinhood Chain in your wallet…"); await ensureChain();
      setMsg("Checking the transaction will go through…");
      await walletRequest(getProvider(), { method: "eth_estimateGas", params: [{ from: account, to: p.transaction.to, value: "0x" + BigInt(p.transaction.value || "0").toString(16), data: p.transaction.data }] }, 30000)
        .catch((e: any) => { throw new Error(`This offer can't be accepted right now (${e?.message || "simulation failed"}). It may have expired or been filled.`); });
      setMsg("Confirm the transaction in your wallet…");
      const hash = await walletRequest(getProvider(), { method: "eth_sendTransaction", params: [{ from: account, to: p.transaction.to, value: "0x" + BigInt(p.transaction.value || "0").toString(16), data: p.transaction.data }] }); setMsg(`Offer accepted — tx ${hash}`); setSheet(null); reload(); }
    catch (e: any) { setMsg(e?.message || "Transaction rejected."); }
    setBusy(false);
  }
  async function doList(token: any) {
    const price = Number(priceIn);
    if (!(price > 0)) { setMsg("Enter a positive price."); return; }
    setBusy(true); setMsg("Preparing listing…");
    const p = await post("/api/prepare-listing", { tokenId: token.id, seller: account, priceEth: price, days: daysIn });
    if (p.status !== "ready") { setBusy(false); setMsg(p.error || "Could not prepare listing."); return; }
    setSheet({ kind: "list-confirm", token, prepared: p }); setBusy(false);
  }
  async function signList(token: any, p: any) {
    setBusy(true); setMsg("Waiting for your wallet signature…");
    try {
      if (p.approvalTx) { setMsg("Approve the marketplace in your wallet first…"); await sendTx(account, p.approvalTx); }
      await ensureChain();
      const signature = await walletRequest(getProvider(), { method: "eth_signTypedData_v4", params: [account, JSON.stringify(seaportTypedData(p.protocolAddress, p.parameters))] });
      setMsg("Signature received — submitting listing to OpenSea…");
      const s = await post("/api/submit-listing", { parameters: p.parameters, signature, protocolAddress: p.protocolAddress });
      setMsg(s.status === "ready" ? `Listed #${token.id} at ${p.price} ETH 🎉` : (s.error || "Listing submission failed."));
      if (s.status === "ready") { setSheet(null); reload(); }
    } catch (e: any) { setMsg(e?.message || "Listing cancelled."); }
    setBusy(false);
  }
  function cancel(token: any) {
    setMsg("To cancel, open the item on OpenSea and cancel there — then relist here at the new price.");
    window.open(itemUrl(token.id), "_blank");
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
    {sheet && <div className="modal" onClick={() => !busy && setSheet(null)}><div className="box" onClick={(e) => e.stopPropagation()}>
      {msg && <p role="status">{msg}</p>}
      {sheet.kind === "list" && <><h3>List Chibi #{sheet.token.id} for sale</h3>
        {sheet.token.image && <img src={sheet.token.image} alt="" />}
        <p className="muted">Floor {floor ? fmt(floor, 7) : "—"} ETH. Total fees 6% (marketplace + creator, as set on OpenSea) come out of the sale price.</p>
        <label>Price (ETH)<br /><input inputMode="decimal" value={priceIn} onChange={(e) => setPriceIn(e.target.value)} style={{ width: "100%", fontSize: 18, padding: 10 }} /></label>
        {floor && Number(priceIn) > 0 && Number(priceIn) < floor / 2 && <p>⚠️ That's below half the floor — double-check before listing.</p>}
        <div className="row" style={{ margin: "12px 0" }}>{[1, 7, 30].map((d) => <button key={d} className={daysIn === d ? "btn" : "btn ghost"} onClick={() => setDaysIn(d)}>{d} day{d > 1 ? "s" : ""}</button>)}</div>
        {Number(priceIn) > 0 && <p>You receive ≈ <b>{fmt(Number(priceIn) * 0.94, 7)} ETH</b> if sold.</p>}
        <div className="row"><button className="btn" disabled={busy} onClick={() => doList(sheet.token)}>{busy ? "Preparing…" : "Continue"}</button>
        <button className="btn ghost" onClick={() => setSheet(null)}>Cancel</button></div></>}
      {sheet.kind === "list-confirm" && <><h3>Confirm listing</h3>
        <p>List <b>#{sheet.token.id}</b> at <b>{sheet.prepared.price} ETH</b> for {sheet.prepared.days} days?</p>
        <p className="muted">Fees {fmt(sheet.prepared.feeEth, 7)} ETH ({sheet.prepared.feeBps / 100}% total) · you receive {fmt(sheet.prepared.netEth, 7)} ETH if sold. Signing is free — no gas unless a one-time marketplace approval is needed.</p>
        <div className="row"><button className="btn" disabled={busy} onClick={() => signList(sheet.token, sheet.prepared)}>{busy ? "Waiting for wallet…" : "Sign & list"}</button>
        <button className="btn ghost" onClick={() => setSheet(null)}>Cancel</button></div></>}
      {sheet.kind === "accept" && <><h3>Accept offer for #{sheet.token.id}?</h3>
        {sheet.token.image && <img src={sheet.token.image} alt="" />}
        <p>Offer: <b>{sheet.offer.amount} {sheet.offer.currency}</b></p>
        <p className="muted">Total fees 6% (marketplace + creator) — estimated net <b>{(sheet.offer.amount * 0.94).toFixed(7)} {sheet.offer.currency}</b>. Gas applies.</p>
        <div className="row"><button className="btn" disabled={busy} onClick={() => doAccept(sheet.token, sheet.offer)}>{busy ? "Waiting for wallet…" : "Accept offer"}</button>
        <button className="btn ghost" onClick={() => setSheet(null)}>Cancel</button></div></>}
    </div></div>}
    {market?.collectionOffer && <p>Best collection-wide offer: <b>{market.collectionOffer.amount} {market.collectionOffer.currency}</b></p>}
    <div className="grid">{hub.tokens.map((t: any) => {
      const m = market?.perToken?.[t.id];
      const best = [m?.bestOffer, market?.collectionOffer].filter(Boolean).sort((a: any, b: any) => b.amount - a.amount)[0];
      return <div className="card" key={t.id}>
        {t.image && <img src={t.image} alt={`Chibi Realm #${t.id}`} loading="lazy" />}
        <b>#{t.id}</b>{t.rank ? <span className="muted"> · rank #{t.rank}</span> : null}
        <div>{(t.traits || []).slice(0, 3).map((tr: any) => <span className="tag" key={tr.type}>{tr.value}</span>)}</div>
        {m?.listing && <p className="muted">Listed at {fmt(m.listing.price, 7)} ETH</p>}
        {best && <p>Best offer: <b>{best.amount} {best.currency}</b>{best === market?.collectionOffer && !m?.bestOffer ? " (collection-wide)" : ""}</p>}
        <div className="row" style={{ marginTop: 8 }}>
          <a className="btn ghost" href="#card">Realm Card</a>
          <a className="btn ghost" href={itemUrl(t.id)} target="_blank" rel="noreferrer">OpenSea ↗</a>
          {isOwner && m?.bestOffer && <button className="btn" onClick={() => setSheet({ kind: "accept", token: t, offer: m.bestOffer })}>Accept offer {m.bestOffer.amount} {m.bestOffer.currency}</button>}
          {isOwner && market?.collectionOffer && market.collectionOffer !== m?.bestOffer && <button className="btn ghost" onClick={() => setSheet({ kind: "accept", token: t, offer: market.collectionOffer })}>Accept collection offer {market.collectionOffer.amount} {market.collectionOffer.currency}</button>}
          {isOwner && !m?.listing && <button className="btn alt" onClick={() => { setPriceIn(floor ? String(floor) : ""); setDaysIn(7); setSheet({ kind: "list", token: t }); }}>List for sale</button>}
          {isOwner && m?.listing && <><button className="btn alt" onClick={() => cancel(t)}>Change price</button>
            <button className="btn ghost" onClick={() => cancel(t)}>Cancel listing</button></>}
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
  const [data, setData] = useState<any>(null); const [q, setQ] = useState(""); const [chainF, setChainF] = useState("");
  const [elig, setElig] = useState<Record<string, any>>({});
  const address = hub?.address;
  useEffect(() => { if (address) api(`/api/drops?address=${address}`).then(setData); }, [address]);
  const all = data?.drops || [];
  const chains = [...new Set(all.map((d: any) => d.chain).filter(Boolean))]
    .sort((a: any, b: any) => (a === "robinhood" ? -1 : b === "robinhood" ? 1 : a === "ethereum" ? -1 : b === "ethereum" ? 1 : String(a).localeCompare(String(b))));
  const filt = (list: any[]) => (list || []).filter((d: any) =>
    (!q || (d.name || "").toLowerCase().includes(q.toLowerCase())) && (!chainF || d.chain === chainF));
  const mintingNow = filt(data?.mintingNow || all.filter((d: any) => d.isMinting));
  const upcoming = filt(data?.upcoming || all.filter((d: any) => !d.isMinting));
  const fresh = filt(data?.fresh || []);
  const totalDrops = (data?.mintingNow?.length || 0) + (data?.upcoming?.length || 0);
  const chainName = (c: string) => c === "robinhood" ? "Robinhood Chain" : c === "ape_chain" ? "ApeChain" : c === "bera_chain" ? "Berachain" : c ? c[0].toUpperCase() + c.slice(1) : c;
  const countdown = (iso?: string) => {
    if (!iso) return ""; const ms = Date.parse(iso) - Date.now();
    if (ms <= 0) return "live now";
    const d = Math.floor(ms / 864e5), h = Math.floor(ms % 864e5 / 36e5), m = Math.floor(ms % 36e5 / 6e4);
    return d > 0 ? `in ${d}d ${h}h` : h > 0 ? `in ${h}h ${m}m` : `in ${m}m`;
  };
  async function checkEligibility(d: any) {
    if (!account) { connect(); return; }
    setElig((e) => ({ ...e, [d.slug]: { state: "signing" } }));
    try {
      const c = await post("/api/drops/eligibility", { action: "challenge", address: account });
      if (c.status !== "ready") { setElig((e) => ({ ...e, [d.slug]: { state: "error", error: c.error || "Couldn't start eligibility check." } })); return; }
      // personal_sign only — free, no gas, no approval, cannot move funds.
      const signature = await getProvider().request({ method: "personal_sign", params: [c.message, account] });
      setElig((e) => ({ ...e, [d.slug]: { state: "checking" } }));
      const v = await post("/api/drops/eligibility", { action: "check", slug: d.slug, address: account, nonce: c.nonce, signature });
      if (v.status === "ready") setElig((e) => ({ ...e, [d.slug]: { state: "done", ...v } }));
      else setElig((e) => ({ ...e, [d.slug]: { state: "error", error: v.error || "Couldn't verify — check on OpenSea." } }));
    } catch (err: any) { setElig((e) => ({ ...e, [d.slug]: { state: "error", error: err?.message || "Signature rejected." } })); }
  }
  const card = (d: any) => {
    const e = elig[d.slug];
    const stageByUuid: Map<string, any> = new Map((d.stages || []).map((s: any) => [s.uuid, s]));
    return <div className="card" key={`${d.slug}-${d.chain}`}>
      {d.image && <img src={d.image} alt="" loading="lazy" />}
      <b>{d.name}</b> <span className="tag">{chainName(d.chain)}</span>
      {d.isMinting && <span className="tag">🔴 Minting now</span>}
      {d.maxSupply && <div className="muted">{d.totalSupply ?? "—"} / {d.maxSupply} minted</div>}
      {(d.stages || []).map((s: any, i: number) => <div key={i} className="muted">
        <span className="tag">{s.label || "Stage"}</span>
        {s.start && <> {Date.parse(s.start) > Date.now() ? `starts ${countdown(s.start)} (${new Date(s.start).toLocaleString()})` : `started ${new Date(s.start).toLocaleString()}`}</>}
        {s.end && Date.parse(s.end) > Date.now() && <> · ends {new Date(s.end).toLocaleString()}</>}
        {s.price !== null && s.price !== undefined && <> · {s.price === 0 ? "Free" : `${fmt(s.price, 6)} ${s.currency}`}</>}
        {s.maxPerWallet ? <> · max {s.maxPerWallet}/wallet</> : null}
        {s.eligibilityType === "public" ? <div>✅ Public stage — open to everyone</div> : <div>🔒 Allowlist stage</div>}
      </div>)}
      {(!d.stages || d.stages.length === 0) && <div className="muted">Stage details on OpenSea.</div>}
      <div className="row" style={{ marginTop: 8 }}>
        <a className="btn" href={d.url} target="_blank" rel="noreferrer">{d.isMinting ? "Mint on OpenSea ↗" : "View on OpenSea ↗"}</a>
        <button className="btn alt" disabled={e?.state === "signing" || e?.state === "checking"} onClick={() => checkEligibility(d)}>
          {e?.state === "signing" ? "Sign in wallet…" : e?.state === "checking" ? "Checking…" : account ? "Check my eligibility" : "Connect to check eligibility"}
        </button>
      </div>
      {e?.state === "done" && <div className="muted" style={{ marginTop: 6 }}>
        {e.eligible ? "✅ You're eligible" : "❌ Not eligible for this drop"}
        {(e.stages || []).map((s: any, i: number) => <div key={i}>
          {stageByUuid.get(s.stageUuid)?.label || "Stage"}: {s.eligible ? `eligible${s.mintsRemaining !== null && s.mintsRemaining !== undefined ? ` · ${s.mintsRemaining} mint(s) remaining` : ""}` : "not eligible"}
        </div>)}
      </div>}
      {e?.state === "error" && <div className="muted" style={{ marginTop: 6 }}>{e.error} <a href={d.url} target="_blank" rel="noreferrer">Check on OpenSea ↗</a></div>}
    </div>;
  };
  return <section id="drops"><h2>🚀 Drops explorer</h2>
    <p className="sub">Other collections minting on OpenSea — Robinhood Chain, Ethereum, Base and more. Unlocked for wallets holding 3+ Chibis. Eligibility check signs a free message (no gas, no approval, cannot move funds); paste-address previews can't confirm allowlist eligibility.</p>
    {!address && <div className="card"><p>Connect or preview a wallet in My Realm to check your access.</p>
      {!account && <button className="btn alt" onClick={connect}>Connect wallet</button>}</div>}
    {data?.status === "locked" && <div className="card">
      <p><b>{data.count} / 3 Chibis</b> — hold {3 - data.count} more to unlock the drops explorer.</p>
      <div style={{ background: "#1b0f33", borderRadius: 999, height: 14 }}><div style={{ width: `${(data.count / 3) * 100}%`, background: "#ffd166", height: 14, borderRadius: 999 }} /></div>
      <p><a className="btn" href="#floor">Shop the floor</a></p></div>}
    {data?.status === "unavailable" && <p className="muted">You're unlocked, but OpenSea's drops feed is unavailable right now. Check back soon.</p>}
    {data?.status === "ready" && <>
      <div className="row" style={{ marginBottom: 14, flexWrap: "wrap" }}>
        <input aria-label="Search drops" placeholder="Search collections…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className={`btn ${!chainF ? "" : "ghost"}`} onClick={() => setChainF("")}>All chains</button>
        {chains.map((c: any) => <button key={c} className={`btn ${chainF === c ? "" : "ghost"}`} onClick={() => setChainF(chainF === c ? "" : c)}>{chainName(c)}</button>)}
      </div>
      {totalDrops <= 3 && <p className="muted">OpenSea currently lists {totalDrops} drop{totalDrops === 1 ? "" : "s"} across all chains — its drops calendar is curated, so new drops appear here as they're announced. Fresh collections below fill the gap meanwhile.</p>}
      <h3>🔴 Minting now ({mintingNow.length})</h3>
      {mintingNow.length === 0 ? <p className="muted">Nothing minting right now{chainF ? ` on ${chainName(chainF)}` : ""} — check Upcoming below.</p>
        : <div className="grid">{mintingNow.map(card)}</div>}
      <h3 style={{ marginTop: 24 }}>🗓️ Upcoming ({upcoming.length})</h3>
      {upcoming.length === 0 ? <p className="muted">No upcoming drops returned by OpenSea right now — check back soon.</p>
        : <div className="grid">{upcoming.map(card)}</div>}
      {fresh.length > 0 && <>
        <h3 style={{ marginTop: 24 }}>🌱 Fresh on Robinhood &amp; beyond ({fresh.length})</h3>
        <p className="muted">Recently created collections on OpenSea, Robinhood Chain first. These are new collections — not confirmed mints — so check each one on OpenSea before buying or minting anything.</p>
        <div className="grid">{fresh.map((f: any) => <div className="card" key={`${f.slug}-${f.chain}`}>
          {f.image && <img src={f.image} alt="" loading="lazy" />}
          <b>{f.name}</b> <span className="tag">{chainName(f.chain)}</span>
          {f.category && <span className="tag">{f.category}</span>}
          {f.createdDate && <div className="muted">Created {new Date(f.createdDate).toLocaleDateString()}</div>}
          {f.totalSupply && <div className="muted">{f.totalSupply.toLocaleString()} items</div>}
          <div className="row" style={{ marginTop: 8 }}>
            <a className="btn" href={f.url} target="_blank" rel="noreferrer">View on OpenSea ↗</a>
          </div>
        </div>)}</div>
      </>}
    </>}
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
      // personal_sign only — no chain switch for holders-chat verification.
      const signature = await getProvider().request({ method: "personal_sign", params: [c.message, account] });
      const v = await post("/api/holders-chat", { action: "verify", nonce: c.nonce, signature });
      if (v.status === "ready") { setJoin(v.joinUrl); setMsg(`Verified holder (${v.count} Chibi${v.count > 1 ? "s" : ""}) 🎉`); }
      else if (v.status === "not-holder") setMsg("This wallet holds no Chibis yet — grab one from the floor to join.");
      else setMsg(v.error || "Verification failed.");
    } catch (e: any) { setMsg(e?.message || "Signature rejected."); }
  }
  return <section id="holders-chat"><h2>💬 Holders Chat</h2>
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

function WalletPicker({ wallets, connecting, onPick, close }: any) {
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    boxRef.current?.querySelector<HTMLElement>("button")?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);
  return <div className="modal" role="dialog" aria-modal="true" aria-label="Choose a wallet" onClick={close}>
    <div className="box wallet-picker" ref={boxRef} onClick={(e) => e.stopPropagation()}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h3 style={{ margin: 0 }}>👛 Connect a wallet</h3>
        <button className="btn ghost" onClick={close} aria-label="Close wallet picker">✕</button>
      </div>
      <p className="muted">Choose any wallet installed in this browser. Connecting only shares your public address — it never asks for your seed phrase and cannot move funds.</p>
      {wallets.length > 0 ? <div className="wallet-list">
        {wallets.map((w: WalletOption) => (
          <button key={w.uuid} className="wallet-option" disabled={!!connecting} onClick={() => onPick(w)}>
            {w.icon ? <img src={w.icon} alt="" /> : <span className="wallet-fallback" aria-hidden="true">👛</span>}
            <span>{w.name}</span>
            {connecting === w.uuid && <span className="muted">Connecting… check your wallet</span>}
          </button>))}
      </div> : <div>
        <p>No wallet found in this browser yet.</p>
        <p className="muted">Install one of these, then come back and tap Connect:</p>
        <div className="row">
          <a className="btn ghost" href="https://metamask.io/download/" target="_blank" rel="noreferrer">MetaMask ↗</a>
          <a className="btn ghost" href="https://rabby.io/" target="_blank" rel="noreferrer">Rabby ↗</a>
          <a className="btn ghost" href="https://zerion.io/download" target="_blank" rel="noreferrer">Zerion ↗</a>
          <a className="btn ghost" href="https://phantom.app/download" target="_blank" rel="noreferrer">Phantom ↗</a>
          <a className="btn ghost" href="https://www.coinbase.com/wallet/downloads" target="_blank" rel="noreferrer">Coinbase Wallet ↗</a>
        </div>
        <p className="muted">No wallet handy? Close this and paste any address in My Realm for a read-only preview.</p>
      </div>}
    </div></div>;
}
