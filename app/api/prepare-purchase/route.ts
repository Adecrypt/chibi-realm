import { os, SLUG, CHAIN_NAME, json, err, eth, encodeFulfillmentData } from "@/lib/server";
export const dynamic = "force-dynamic";
// Revalidates the exact listing, then asks OpenSea for fulfillment data.
export async function POST(req: Request) {
  try {
    const { tokenId, buyer } = await req.json();
    if (!tokenId || !buyer) return json({ status: "invalid", error: "tokenId and buyer required" }, 400);
    const j = await os(`/listings/collection/${SLUG}/best?limit=50`, { method: "GET" }, 0);
    const listing = (j.listings || []).find((l: any) => Number(l.protocol_data?.parameters?.offer?.[0]?.identifierOrCriteria) === Number(tokenId));
    if (!listing) return json({ status: "gone", error: "That listing is no longer available at the floor. Refresh and try another." }, 404);
    const price = eth(listing.price.current.value);
    const f = await os(`/listings/fulfillment_data`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ listing: { hash: listing.order_hash, chain: CHAIN_NAME, protocol_address: listing.protocol_address }, fulfiller: { address: buyer } }) });
    const tx = f.fulfillment_data?.transaction;
    if (!tx) return json({ status: "unavailable", error: "OpenSea did not return a transaction." }, 502);
    return json({ status: "ready", tokenId: Number(tokenId), price, total: price, currency: listing.price.current.currency || "ETH",
      transaction: { to: tx.to, value: String(tx.value), data: encodeFulfillmentData(tx.input_data) } });
  } catch (e) { return err(e); }
}
