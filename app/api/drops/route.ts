import { os, holdingsOf, json, eth } from "@/lib/server";
export const dynamic = "force-dynamic";

// OpenSea Drops API (docs.opensea.io/docs/mint-from-a-drop + live OpenAPI):
// GET /api/v2/drops?type=featured|upcoming|recently_minted&chains=a,b&limit=1..100&cursor=
// List items carry is_minting + active_stage/next_stage (no stages array);
// GET /api/v2/drops/{slug} carries full stages[] + total/max supply.
const CHAINS = ["robinhood", "ethereum", "base", "polygon", "arbitrum", "optimism", "zora", "ape_chain", "bera_chain", "unichain", "shape", "ronin", "soneium", "sei", "avalanche"];
const NATIVE: Record<string, string> = { robinhood: "ETH", ethereum: "ETH", base: "ETH", arbitrum: "ETH", optimism: "ETH", zora: "ETH", unichain: "ETH", shape: "ETH", soneium: "ETH", polygon: "POL", ape_chain: "APE", bera_chain: "BERA", ronin: "RON", sei: "SEI", avalanche: "AVAX" };

function mapStage(s: any, chain: string) {
  if (!s) return null;
  const wei = s.price ?? null;
  return {
    uuid: s.uuid || null,
    label: s.label || (s.stage_type === "public_sale" ? "Public" : s.stage_type || "Stage"),
    stageType: s.stage_type || null,
    eligibilityType: s.stage_type === "public_sale" ? "public" : "allowlist",
    start: s.start_time || null, end: s.end_time || null,
    price: wei !== null && wei !== undefined && String(wei) !== "" ? eth(String(wei)) : null,
    priceWei: wei !== null && wei !== undefined ? String(wei) : null,
    currency: !s.price_currency_address || /^0x0+$/.test(s.price_currency_address) ? (NATIVE[chain] || "ETH") : "token",
    maxPerWallet: s.max_per_wallet !== undefined && s.max_per_wallet !== null ? Number(s.max_per_wallet) : null,
    supplyCap: s.max_token_supply_for_stage ? Number(s.max_token_supply_for_stage) : null,
    allowlistCount: s.allowlist_wallet_count ?? null,
  };
}

async function fetchType(type: string) {
  const out: any[] = []; let cursor: string | null = null;
  for (let page = 0; page < 3; page++) {
    const j = await os(`/drops?type=${type}&chains=${CHAINS.join(",")}&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, {}, 300);
    out.push(...(j.drops || [])); cursor = j.next || null;
    if (!cursor) break;
  }
  return out;
}

export async function GET(req: Request) {
  const address = new URL(req.url).searchParams.get("address") || "";
  try {
    const count = address ? (await holdingsOf(address)).length : 0;
    if (count < 3) return json({ status: "locked", count, needed: 3 });
    const [featured, upcomingRaw] = await Promise.all([
      fetchType("featured").catch(() => []),
      fetchType("upcoming").catch(() => []),
    ]);
    const seen = new Map<string, any>();
    for (const d of [...featured, ...upcomingRaw]) {
      const slug = d.collection_slug || d.slug; if (!slug) continue;
      const key = `${slug}|${d.chain || ""}`;
      if (!seen.has(key)) seen.set(key, d);
    }
    const drops = [...seen.values()].map((d: any) => {
      const chain = d.chain || "ethereum";
      const active = mapStage(d.active_stage, chain);
      const next = mapStage(d.next_stage, chain);
      return {
        slug: d.collection_slug || d.slug, name: d.collection_name || d.collection_slug,
        image: d.image_url || null, chain, isMinting: !!d.is_minting,
        stages: [active, next].filter(Boolean) as any[], activeStage: active, nextStage: next,
        totalSupply: null as number | null, maxSupply: null as number | null,
        url: d.opensea_url || `https://opensea.io/collection/${d.collection_slug}`,
      };
    });
    // Enrich with full stage list + supply (detail endpoint), capped for rate limits.
    await Promise.all(drops.slice(0, 40).map(async (d) => {
      try {
        const det = await os(`/drops/${encodeURIComponent(d.slug)}`, {}, 300);
        if (Array.isArray(det.stages) && det.stages.length) d.stages = det.stages.map((s: any) => mapStage(s, d.chain)).filter(Boolean);
        d.totalSupply = det.total_supply ? Number(det.total_supply) : null;
        d.maxSupply = det.max_supply ? Number(det.max_supply) : null;
        if (det.is_minting !== undefined) d.isMinting = !!det.is_minting;
        if (det.image_url && !d.image) d.image = det.image_url;
      } catch {}
    }));
    const now = Date.now();
    const live = (d: any) => d.isMinting || (d.stages || []).some((s: any) =>
      s.start && Date.parse(s.start) <= now && (!s.end || Date.parse(s.end) > now));
    const future = (d: any) => (d.stages || []).some((s: any) => s.start && Date.parse(s.start) > now);
    const mintingNow = drops.filter(live).sort((a, b) =>
      (a.chain === "robinhood" ? 0 : 1) - (b.chain === "robinhood" ? 0 : 1));
    const upcoming = drops.filter((d) => !live(d) && (future(d) || !d.stages.length))
      .sort((a, b) => Date.parse(a.nextStage?.start || a.stages?.[0]?.start || "2999-01-01") -
                      Date.parse(b.nextStage?.start || b.stages?.[0]?.start || "2999-01-01"));
    return json({ status: "ready", count, mintingNow, upcoming, drops: [...mintingNow, ...upcoming] });
  } catch (e: any) {
    return json({ status: "unavailable", error: String(e?.message || e), mintingNow: [], upcoming: [], drops: [] }, 200);
  }
}
