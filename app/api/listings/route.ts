import { os, SLUG, json, err, eth, census } from "@/lib/server";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const j = await os(`/listings/collection/${SLUG}/best?limit=50`);
    const cen = await census().catch(() => null);
    const img = new Map((cen?.tokens || []).map((t) => [t.id, t.image]));
    const seen = new Set<number>(); const listings: any[] = [];
    for (const l of j.listings || []) {
      const offer = l.protocol_data?.parameters?.offer?.[0];
      const id = Number(offer?.identifierOrCriteria);
      if (!id || seen.has(id)) continue; seen.add(id);
      const price = eth(l.price?.current?.value || "0");
      listings.push({ tokenId: id, price, currency: l.price?.current?.currency || "ETH", orderHash: l.order_hash, protocolAddress: l.protocol_address, image: img.get(id) || null, seller: l.protocol_data?.parameters?.offerer || null, endTime: l.protocol_data?.parameters?.endTime || null });
      if (listings.length >= 12) break;
    }
    listings.sort((a, b) => a.price - b.price);
    return json({ status: "ready", listings, updatedAt: new Date().toISOString() });
  } catch (e) { return err(e); }
}
