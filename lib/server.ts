import { createPublicClient, encodeFunctionData, http, recoverMessageAddress, type Address, type Hex } from "viem";

export const SLUG = "chibi-realm-";
export const CONTRACT = "0x8071628bb4d65b05c7e319942774737643b1625b" as Address;
export const CHAIN_ID = 4663;
export const CHAIN_NAME = "robinhood";
export const SUPPLY = 1111;
export const MARKETPLACE_FEE_BPS = 600; // 6%
export const RPC = process.env.ROBINHOOD_RPC_URL || "https://rpc.mainnet.chain.robinhood.com";

export const chain = {
  id: CHAIN_ID, name: "Robinhood Chain",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
  blockExplorers: { default: { name: "Blockscout", url: "https://robinhoodchain.blockscout.com" } },
  contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
} as const;
export const pub = createPublicClient({ chain: chain as any, transport: http(RPC) });

// ---- OpenSea API (key server-side only; instant-key fallback) ----
let instantKey: { key: string; at: number } | null = null;
async function apiKey(): Promise<string | null> {
  if (process.env.OPENSEA_API_KEY) return process.env.OPENSEA_API_KEY;
  if (instantKey && Date.now() - instantKey.at < 12 * 3600e3) return instantKey.key;
  try {
    const r = await fetch("https://api.opensea.io/api/v2/auth/keys", { method: "POST", headers: { "content-type": "application/json" }, body: "{}", cache: "no-store" });
    if (r.ok) { const j: any = await r.json(); const k = j.api_key || j.key; if (k) { instantKey = { key: k, at: Date.now() }; return k; } }
  } catch {}
  return null;
}
export async function os(path: string, init: RequestInit = {}, revalidate = 900): Promise<any> {
  const key = await apiKey();
  const r = await fetch(`https://api.opensea.io/api/v2${path}`, {
    ...init,
    headers: { accept: "application/json", ...(key ? { "x-api-key": key } : {}), ...(init.headers || {}) },
    next: init.method && init.method !== "GET" ? undefined : { revalidate },
    cache: init.method && init.method !== "GET" ? "no-store" : undefined,
  } as any);
  const text = await r.text();
  let j: any; try { j = JSON.parse(text); } catch { j = { raw: text }; }
  if (!r.ok) throw Object.assign(new Error(j?.errors?.[0] || j?.detail || `OpenSea ${r.status}`), { status: r.status, body: j });
  return j;
}
export const hasKey = () => !!process.env.OPENSEA_API_KEY;

// ---- in-memory cache ----
const cache = new Map<string, { at: number; v: any }>();
export async function cached<T>(k: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const c = cache.get(k);
  if (c && Date.now() - c.at < ttlMs) return c.v;
  const v = await fn(); cache.set(k, { at: Date.now(), v }); return v;
}

// ---- on-chain owners (batched ownerOf scan) ----
const OWNER_ABI = [{ type: "function", name: "ownerOf", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ type: "address" }] }] as const;
export async function ownersMap(): Promise<Map<number, string>> {
  return cached("owners", 5 * 60e3, async () => {
    const map = new Map<number, string>();
    const ids = Array.from({ length: SUPPLY }, (_, i) => i + 1);
    for (let start = 0; start < ids.length; start += 200) {
      const slice = ids.slice(start, start + 200);
      const results = await pub.multicall({
        contracts: slice.map((id) => ({ address: CONTRACT, abi: OWNER_ABI, functionName: "ownerOf", args: [BigInt(id)] })),
        allowFailure: true,
      } as any);
      results.forEach((r: any, i: number) => { if (r.status === "success" && r.result) map.set(slice[i], String(r.result).toLowerCase()); });
    }
    if (map.size < SUPPLY * 0.9) throw new Error("On-chain owner scan incomplete — RPC may be rate-limited. Set ROBINHOOD_RPC_URL to a dedicated endpoint.");
    return map;
  });
}
export async function holdingsOf(address: string): Promise<number[]> {
  const m = await ownersMap(); const a = address.toLowerCase();
  return [...m.entries()].filter(([, o]) => o === a).map(([id]) => id).sort((x, y) => x - y);
}

// ---- census (all tokens, traits, rarity) ----
export type CensusToken = { id: number; name: string; description: string | null; image: string | null; traits: { type: string; value: string }[]; score: number; rank: number };
export async function census(): Promise<{ tokens: CensusToken[]; traitCounts: Record<string, Record<string, number>> }> {
  return cached("census", 3600e3, async () => {
    const raw: any[] = []; let next: string | null = null;
    for (let page = 0; page < 8; page++) {
      const j = await os(`/collection/${SLUG}/nfts?limit=200${next ? `&next=${encodeURIComponent(next)}` : ""}`, {}, 3600);
      raw.push(...(j.nfts || [])); next = j.next || null; if (!next) break;
    }
    const traitCounts: Record<string, Record<string, number>> = {};
    const tokens: CensusToken[] = raw.map((n: any) => {
      const traits = (n.traits || []).map((t: any) => ({ type: String(t.trait_type), value: String(t.value) }));
      traits.forEach((t: any) => { traitCounts[t.type] ??= {}; traitCounts[t.type][t.value] = (traitCounts[t.type][t.value] || 0) + 1; });
      return { id: Number(n.identifier), name: n.name || `Chibi Realm #${n.identifier}`, description: n.description || null, image: n.image_url || null, traits, score: 0, rank: 0 };
    }).filter((t) => t.id >= 1 && t.id <= SUPPLY);
    const total = tokens.length || SUPPLY;
    tokens.forEach((t) => { t.score = Math.round(t.traits.reduce((s, tr) => s + total / (traitCounts[tr.type][tr.value] || total), 0) * 100) / 100; });
    [...tokens].sort((a, b) => b.score - a.score).forEach((t, i) => { t.rank = i + 1; });
    tokens.sort((a, b) => a.id - b.id);
    return { tokens, traitCounts };
  });
}

// ---- floor history (KV if configured, else in-memory, honest label) ----
type Snap = { at: string; floor: number | null; owners: number | null; volume: number | null };
const memHistory: Snap[] = [];
export async function recordSnapshot(s: Snap) {
  const last = memHistory[memHistory.length - 1];
  if (!last || Date.now() - Date.parse(last.at) > 14 * 60e3) memHistory.push(s);
  if (process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN) {
    try {
      await fetch(`${process.env.KV_REST_API_URL}/lpush/chibi:floor-history/${encodeURIComponent(JSON.stringify(s))}`, { headers: { Authorization: `Bearer ${process.env.KV_REST_API_TOKEN}` }, cache: "no-store" });
    } catch {}
  }
}
export async function floorHistory(): Promise<{ points: Snap[]; persistent: boolean }> {
  if (process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN) {
    try {
      const r = await fetch(`${process.env.KV_REST_API_URL}/lrange/chibi:floor-history/0/499`, { headers: { Authorization: `Bearer ${process.env.KV_REST_API_TOKEN}` }, cache: "no-store" });
      const j: any = await r.json();
      const pts = (j.result || []).map((x: string) => { try { return JSON.parse(x); } catch { return null; } }).filter(Boolean).reverse();
      if (pts.length) return { points: pts, persistent: true };
    } catch {}
  }
  return { points: memHistory, persistent: false };
}

// ---- signed-message challenges (holders chat) ----
const challenges = new Map<string, { address: string; expires: number; message: string }>();
export function makeChallenge(address: string) {
  const nonce = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const message = `Chibi Realm holders chat verification\nAddress: ${address}\nNonce: ${nonce}\nThis signature is free, needs no gas, grants no approval, and cannot move funds.`;
  challenges.set(nonce, { address: address.toLowerCase(), expires: Date.now() + 5 * 60e3, message });
  return { nonce, message };
}
export async function verifyChallenge(nonce: string, signature: string): Promise<string | null> {
  const c = challenges.get(nonce); challenges.delete(nonce);
  if (!c || c.expires < Date.now()) return null;
  try {
    const rec = await recoverMessageAddress({ message: c.message, signature: signature as any });
    if (rec.toLowerCase() === c.address) return c.address;
  } catch {}
  return null;
}
// ---- Seaport fulfillment calldata ----
// OpenSea fulfillment_data returns transaction.input_data as an OBJECT holding the
// fulfillAdvancedOrder arguments, not hex calldata. eth_sendTransaction needs a hex
// string, so encode it server-side. If OpenSea ever returns hex, pass it through.
const offerItem = [
  { name: "itemType", type: "uint8" }, { name: "token", type: "address" },
  { name: "identifierOrCriteria", type: "uint256" }, { name: "startAmount", type: "uint256" },
  { name: "endAmount", type: "uint256" },
] as const;
const considerationItem = [
  ...offerItem, { name: "recipient", type: "address" },
] as const;
export const SEAPORT_FULFILL_ADVANCED_ORDER_ABI = [{
  type: "function", name: "fulfillAdvancedOrder", stateMutability: "payable",
  inputs: [
    { name: "advancedOrder", type: "tuple", components: [
      { name: "parameters", type: "tuple", components: [
        { name: "offerer", type: "address" }, { name: "zone", type: "address" },
        { name: "offer", type: "tuple[]", components: offerItem },
        { name: "consideration", type: "tuple[]", components: considerationItem },
        { name: "orderType", type: "uint8" }, { name: "startTime", type: "uint256" },
        { name: "endTime", type: "uint256" }, { name: "zoneHash", type: "bytes32" },
        { name: "salt", type: "uint256" }, { name: "conduitKey", type: "bytes32" },
        { name: "totalOriginalConsiderationItems", type: "uint256" },
      ] },
      { name: "numerator", type: "uint120" }, { name: "denominator", type: "uint120" },
      { name: "signature", type: "bytes" }, { name: "extraData", type: "bytes" },
    ] },
    { name: "criteriaResolvers", type: "tuple[]", components: [
      { name: "orderIndex", type: "uint256" }, { name: "side", type: "uint8" },
      { name: "index", type: "uint256" }, { name: "identifier", type: "uint256" },
      { name: "criteriaProof", type: "bytes32[]" },
    ] },
    { name: "fulfillerConduitKey", type: "bytes32" },
    { name: "recipient", type: "address" },
  ],
  outputs: [{ name: "fulfilled", type: "bool" }],
}] as const;

const bi = (v: any) => BigInt(String(v ?? 0));
const num = (v: any) => Number(v ?? 0);
export function encodeFulfillmentData(inputData: any): Hex {
  if (typeof inputData === "string") {
    if (/^0x[0-9a-fA-F]*$/.test(inputData)) return inputData as Hex;
    throw new Error("OpenSea returned unexpected transaction data.");
  }
  const ao = inputData?.advancedOrder;
  const p = ao?.parameters;
  if (!ao || !p) throw new Error("OpenSea returned unexpected transaction data.");
  const item = (i: any) => ({
    itemType: num(i.itemType), token: i.token,
    identifierOrCriteria: bi(i.identifierOrCriteria),
    startAmount: bi(i.startAmount), endAmount: bi(i.endAmount),
  });
  return encodeFunctionData({
    abi: SEAPORT_FULFILL_ADVANCED_ORDER_ABI,
    functionName: "fulfillAdvancedOrder",
    args: [
      {
        parameters: {
          offerer: p.offerer, zone: p.zone,
          offer: (p.offer || []).map(item),
          consideration: (p.consideration || []).map((i: any) => ({ ...item(i), recipient: i.recipient })),
          orderType: num(p.orderType), startTime: bi(p.startTime), endTime: bi(p.endTime),
          zoneHash: p.zoneHash, salt: bi(p.salt), conduitKey: p.conduitKey,
          totalOriginalConsiderationItems: bi(p.totalOriginalConsiderationItems),
        },
        numerator: bi(ao.numerator ?? 1), denominator: bi(ao.denominator ?? 1),
        signature: ao.signature || "0x", extraData: ao.extraData || "0x",
      },
      (inputData.criteriaResolvers || []).map((r: any) => ({
        orderIndex: bi(r.orderIndex), side: num(r.side), index: bi(r.index),
        identifier: bi(r.identifier), criteriaProof: r.criteriaProof || [],
      })),
      inputData.fulfillerConduitKey,
      inputData.recipient,
    ],
  } as any);
}

export const json = (v: any, status = 200) => Response.json(v, { status });
export const err = (e: any) => json({ status: "unavailable", error: String(e?.message || e) }, e?.status === 429 ? 429 : 502);
export const eth = (wei: string | number) => Number(BigInt(String(wei))) / 1e18;
