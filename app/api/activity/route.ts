import { os, SLUG, json, err, eth, census } from "@/lib/server";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const j = await os(`/events/collection/${SLUG}?limit=50`);
    const cen = await census().catch(() => null);
    const img = new Map((cen?.tokens || []).map((t) => [t.id, t.image]));
    const events = (j.asset_events || []).map((e: any) => {
      const id = Number(e.nft?.identifier);
      const pay = e.payment || e.criteria?.payment || {};
      return { type: e.event_type, tokenId: id || null, image: img.get(id) || e.nft?.image_url || null,
        price: pay.quantity ? eth(pay.quantity) : null, symbol: pay.symbol || "ETH",
        at: e.event_timestamp ? new Date(e.event_timestamp * 1000).toISOString() : null,
        from: e.seller || e.maker || null, to: e.buyer || e.taker || null, tx: e.transaction || null };
    }).filter((e: any) => ["sale", "listing", "offer", "collection_offer"].includes(e.type)).slice(0, 30);
    return json({ status: "ready", events, updatedAt: new Date().toISOString() });
  } catch (e) { return err(e); }
}
