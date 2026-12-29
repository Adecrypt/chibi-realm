import { os, SLUG, json, err, eth, census } from "@/lib/server";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const types = ["sale", "listing", "offer", "collection_offer"];
    const results = await Promise.all(types.map((t) =>
      os(`/events/collection/${SLUG}?event_type=${t}&limit=30`, {}, 300).catch(() => ({ asset_events: [] }))));
    const cen = await census().catch(() => null);
    const img = new Map((cen?.tokens || []).map((t) => [t.id, t.image]));
    const events = results.flatMap((j: any) => j.asset_events || []).map((e: any) => {
      const id = Number(e.nft?.identifier);
      const pay = e.payment || e.criteria?.payment || {};
      return { type: e.event_type, tokenId: id || null, image: img.get(id) || e.nft?.image_url || null,
        price: pay.quantity ? eth(pay.quantity) : null, symbol: pay.symbol || "ETH",
        at: e.event_timestamp ? new Date(e.event_timestamp * 1000).toISOString() : null,
        from: e.seller || e.maker || null, to: e.buyer || e.taker || null, tx: e.transaction || null };
    }).filter((e: any) => types.includes(e.type))
      .sort((a: any, b: any) => String(b.at || "").localeCompare(String(a.at || ""))).slice(0, 30);
    return json({ status: "ready", events, updatedAt: new Date().toISOString() });
  } catch (e) { return err(e); }
}
