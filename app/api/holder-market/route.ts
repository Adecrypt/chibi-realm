import { os, SLUG, json, err, eth } from "@/lib/server";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  try {
    const { tokenIds } = await req.json();
    const ids: number[] = (tokenIds || []).map(Number).slice(0, 100);
    const [offersJ, listingsJ] = await Promise.all([
      os(`/offers/collection/${SLUG}/all?limit=100`, {}, 60).catch(() => ({ offers: [] })),
      os(`/listings/collection/${SLUG}/all?limit=100`, {}, 60).catch(() => ({ listings: [] })),
    ]);
    const perToken: Record<number, any> = {};
    ids.forEach((id) => { perToken[id] = { bestOffer: null, listing: null }; });
    let collectionOffer: any = null;
    const nowSec = Math.floor(Date.now() / 1000);
    for (const o of offersJ.offers || []) {
      const end = Number(o.protocol_data?.parameters?.endTime || 0);
      if (end && end <= nowSec) continue; // expired offers must not show as accept-able
      const crit = o.criteria?.encoded_token_ids || o.criteria?.contract?.address;
      const amount = o.price?.value ? eth(o.price.value) : 0;
      const entry = { amount, currency: o.price?.currency || "WETH", orderHash: o.order_hash, protocolAddress: o.protocol_address,
        maker: o.protocol_data?.parameters?.offerer, endTime: o.protocol_data?.parameters?.endTime };
      const tokenCrit = o.criteria?.trait || o.criteria?.encoded_token_ids;
      if (!tokenCrit) { if (!collectionOffer || amount > collectionOffer.amount) collectionOffer = entry; }
      // item offers: consideration item identifier
      const cons = o.protocol_data?.parameters?.consideration?.find((c: any) => c.itemType === 2 || c.itemType === 3);
      const tid = Number(cons?.identifierOrCriteria);
      if (ids.includes(tid) && (!perToken[tid].bestOffer || amount > perToken[tid].bestOffer.amount)) perToken[tid].bestOffer = entry;
    }
    for (const l of listingsJ.listings || []) {
      const tid = Number(l.protocol_data?.parameters?.offer?.[0]?.identifierOrCriteria);
      if (ids.includes(tid)) perToken[tid].listing = { price: eth(l.price.current.value), currency: l.price.current.currency || "ETH", orderHash: l.order_hash, protocolAddress: l.protocol_address, endTime: l.protocol_data?.parameters?.endTime };
    }
    return json({ status: "ready", perToken, collectionOffer, marketplaceFeeBps: 600, creatorFeeBps: 0 });
  } catch (e) { return err(e); }
}
