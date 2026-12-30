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

async function fetchType(type: string, chain?: string) {
  const out: any[] = []; let cursor: string | null = null;
  for (let page = 0; page < 3; page++) {
    const j = await os(`/drops?type=${type}&limit=100${chain ? `&chains=${chain}` : ""}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, {}, 300);
    out.push(...(j.drops || [])); cursor = j.next || null;
    if (!cursor) break;
  }
  return out;
}
async function fetchAll(type: string) {
  // All-chains query is curated/sparse; per-chain queries surface more
  // (especially Robinhood). Merge + dedupe happens in the caller.
  const chains = [undefined, "robinhood", "ethereum", "base", "polygon", "arbitrum", "optimism", "solana"];
  const res = await Promise.all(chains.map((c) => fetchType(type, c).catch(() => [])));
  return res.flat();
}

export async function GET(req: Request) {
  const address = new URL(req.url).searchParams.get("address") || "";
  try {
    const count = address ? (await holdingsOf(address)).length : 0;
    if (count < 3) return json({ status: "locked", count, needed: 3 });
    // NOTE: recently_minted is deliberately NOT fetched — it returns drops
    // that already minted, which polluted both sections (Ademola flagged
    // minted-out projects showing as minting/upcoming, 2026-12-30).
    const [featured, upcomingRaw] = await Promise.all([
      fetchAll("featured").catch(() => []),
      fetchAll("upcoming").catch(() => []),
    ]);
    const recentRaw: any[] = [];
    const seen = new Map<string, any>();
    for (const d of [...featured, ...upcomingRaw, ...recentRaw]) {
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
    await Promise.all(drops.slice(0, 80).map(async (d) => {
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
    // Strict classification by real stage windows + OpenSea is_minting:
    // minting-now needs is_minting AND a stage live right now AND supply
    // not exhausted; upcoming needs a stage starting in the future.
    // Drops with no stage data are excluded from both (can't verify).
    const stageLive = (s: any) => s.start && Date.parse(s.start) <= now && (!s.end || Date.parse(s.end) > now);
    const live = (d: any) => d.isMinting && (d.stages || []).some(stageLive) &&
      !(d.maxSupply && d.totalSupply >= d.maxSupply);
    const future = (d: any) => (d.stages || []).some((s: any) => s.start && Date.parse(s.start) > now);
    const mintingNow = drops.filter(live).sort((a, b) =>
      (a.chain === "robinhood" ? 0 : 1) - (b.chain === "robinhood" ? 0 : 1));
    const upcoming = drops.filter((d) => !live(d) && future(d) && !(d.stages || []).some(stageLive))
      .sort((a, b) => Date.parse(a.nextStage?.start || a.stages?.[0]?.start || "2999-01-01") -
                      Date.parse(b.nextStage?.start || b.stages?.[0]?.start || "2999-01-01"));
    // Fresh collections: OpenSea's drops calendar is curated and often sparse
    // (and may list zero Robinhood drops), so also surface recently-created
    // collections, Robinhood first. These are NOT confirmed mints — UI copy
    // says so. List schema (CollectionResponse) has no created_date/supply;
    // map defensively in case they appear. order_by=created_date per OpenAPI example.
    const dropSlugs = new Set(drops.map((d) => d.slug));
    const freshRaw = await Promise.all(
      [["robinhood", 100], ["ethereum", 50], ["base", 50]].map(async ([chain, limit]) => {
        try {
          const j = await os(`/collections?chain=${chain}&order_by=created_date&limit=${limit}`, {}, 600);
          return (j.collections || []).map((c: any) => ({ c, chain }));
        } catch { return []; }
      }));
    const freshSeen = new Set<string>();
    const fresh = freshRaw.flat().map(({ c, chain }: any) => ({
      slug: c.collection || c.slug, name: c.name || c.collection,
      image: c.image_url || null,
      chain: c.contracts?.[0]?.chain || chain,
      createdDate: c.created_date || null,
      totalSupply: c.total_supply ? Number(c.total_supply) : null,
      category: c.category || null,
      url: c.opensea_url || `https://opensea.io/collection/${c.collection}`,
      _disabled: !!c.is_disabled || !!c.is_nsfw,
    })).filter((f: any) => {
      if (!f.slug || f.slug === "chibi-realm-" || f._disabled || !f.image || !f.name) return false;
      if (/test|testing/i.test(f.name) || /test/i.test(f.slug)) return false;
      if (dropSlugs.has(f.slug) || freshSeen.has(f.slug)) return false;
      freshSeen.add(f.slug); return true;
    }).sort((a: any, b: any) =>
      ((a.chain === "robinhood" ? 0 : 1) - (b.chain === "robinhood" ? 0 : 1)) ||
      (Date.parse(b.createdDate || "") || 0) - (Date.parse(a.createdDate || "") || 0))
      .slice(0, 12).map(({ _disabled, ...f }: any) => f);
    // Promote fresh collections that are verifiably minting/upcoming drops:
    // check each fresh slug against the drop-detail endpoint; only real
    // stage windows + is_minting move them into the sections above.
    const freshFinal: any[] = [];
    await Promise.all(fresh.map(async (f: any) => {
      try {
        const det = await os(`/drops/${encodeURIComponent(f.slug)}`, {}, 600);
        const stages = (det.stages || []).map((st: any) => mapStage(st, f.chain)).filter(Boolean);
        const cand = { slug: f.slug, name: f.name, image: f.image, chain: f.chain,
          isMinting: !!det.is_minting, stages, activeStage: null, nextStage: null,
          totalSupply: det.total_supply ? Number(det.total_supply) : null,
          maxSupply: det.max_supply ? Number(det.max_supply) : null, url: f.url };
        if (live(cand)) { mintingNow.push(cand); return; }
        if (future(cand) && !stages.some(stageLive)) { upcoming.push(cand); return; }
      } catch {}
      freshFinal.push(f);
    }));
    mintingNow.sort((a: any, b: any) => (a.chain === "robinhood" ? 0 : 1) - (b.chain === "robinhood" ? 0 : 1));
    return json({ status: "ready", count, mintingNow, upcoming, fresh: freshFinal, drops: [...mintingNow, ...upcoming] });
  } catch (e: any) {
    return json({ status: "unavailable", error: String(e?.message || e), mintingNow: [], upcoming: [], fresh: [], drops: [] }, 200);
  }
}
