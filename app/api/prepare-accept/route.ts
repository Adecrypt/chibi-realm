import { os, CHAIN_NAME, CONTRACT, json, err, ownersMap, encodeFulfillmentData } from "@/lib/server";
import { getAddress } from "viem";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  try {
    const { tokenId, orderHash, protocolAddress, seller } = await req.json();
    if (!tokenId || !orderHash || !seller) return json({ status: "invalid", error: "Missing fields" }, 400);
    const owner = (await ownersMap()).get(Number(tokenId));
    if (!owner || owner !== String(seller).toLowerCase()) return json({ status: "not-owner", error: "Connected wallet does not own this Chibi." }, 403);
    const sellerCs = getAddress(seller);
    let f: any; let lastErr: any;
    for (const consideration of [
      { asset_contract_address: CONTRACT, token_id: String(tokenId) },
      { asset_contract_address: CONTRACT, token_id: String(tokenId), chain: CHAIN_NAME },
    ]) {
      try {
        f = await os(`/offers/fulfillment_data`, { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ offer: { hash: orderHash, chain: CHAIN_NAME, protocol_address: protocolAddress },
            fulfiller: { address: sellerCs }, consideration }) });
        break;
      } catch (e: any) { lastErr = e; console.error(`[accept] fulfillment_data failed: ${e?.message || e}`); }
    }
    if (!f) throw lastErr;
    const tx = f.fulfillment_data?.transaction;
    if (!tx) return json({ status: "unavailable", error: "OpenSea did not return a transaction." }, 502);
    return json({ status: "ready", tokenId: Number(tokenId), transaction: { to: tx.to, value: String(tx.value), data: encodeFulfillmentData(tx.input_data) } });
  } catch (e) { return err(e); }
}
