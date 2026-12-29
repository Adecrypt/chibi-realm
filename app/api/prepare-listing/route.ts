import { os, SLUG, CONTRACT, CHAIN_NAME, json, err, ownersMap, pub } from "@/lib/server";
import { encodeFunctionData, parseEther } from "viem";
export const dynamic = "force-dynamic";
const CONDUIT = "0x1E0049783F008A0085193E00003D00cd54003c71";
const CONDUIT_KEY = "0x0000007b02230091a7ed01230072f7006a004d60";
const ZERO = "0x0000000000000000000000000000000000000000";
export async function POST(req: Request) {
  try {
    const { tokenId, seller, priceEth, days } = await req.json();
    const price = Number(priceEth);
    if (!tokenId || !seller || !(price > 0) || ![1, 7, 30].includes(Number(days)))
      return json({ status: "invalid", error: "tokenId, seller, positive priceEth and days 1/7/30 required" }, 400);
    const owner = (await ownersMap()).get(Number(tokenId));
    if (!owner || owner !== String(seller).toLowerCase()) return json({ status: "not-owner", error: "Connected wallet does not own this Chibi." }, 403);
    const [col, listingsJ] = await Promise.all([os(`/collections/${SLUG}`), os(`/listings/collection/${SLUG}/best?limit=1`, {}, 60)]);
    const protocolAddress = listingsJ.listings?.[0]?.protocol_address;
    if (!protocolAddress) return json({ status: "unavailable", error: "Could not resolve Seaport protocol address." }, 502);
    const fee = (col.fees || []).find((f: any) => f.required) || { fee: 6, recipient: null };
    const feeBps = Math.round(Number(fee.fee) * 100);
    const total = parseEther(String(price));
    const feeAmount = (total * BigInt(feeBps)) / 10000n;
    const sellerAmount = total - feeAmount;
    const now = Math.floor(Date.now() / 1000);
    const consideration: any[] = [{ itemType: 0, token: ZERO, identifierOrCriteria: "0", startAmount: sellerAmount.toString(), endAmount: sellerAmount.toString(), recipient: seller }];
    if (feeAmount > 0n && fee.recipient) consideration.push({ itemType: 0, token: ZERO, identifierOrCriteria: "0", startAmount: feeAmount.toString(), endAmount: feeAmount.toString(), recipient: fee.recipient });
    let counter = "0";
    try {
      const c = await pub.readContract({ address: protocolAddress, abi: [{ type: "function", name: "getCounter", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] }] as any, functionName: "getCounter", args: [seller] } as any);
      counter = String(c);
    } catch {}
    const parameters = {
      offerer: seller, zone: ZERO, zoneHash: "0x" + "0".repeat(64),
      startTime: String(now), endTime: String(now + Number(days) * 86400),
      orderType: 0, salt: String(BigInt("0x" + Math.random().toString(16).slice(2).padEnd(16, "0"))),
      conduitKey: CONDUIT_KEY, counter,
      offer: [{ itemType: 2, token: CONTRACT, identifierOrCriteria: String(tokenId), startAmount: "1", endAmount: "1" }],
      consideration, totalOriginalConsiderationItems: consideration.length,
    };
    let approvalTx = null;
    try {
      const approved = await pub.readContract({ address: CONTRACT, abi: [{ type: "function", name: "isApprovedForAll", stateMutability: "view", inputs: [{ type: "address" }, { type: "address" }], outputs: [{ type: "bool" }] }] as any, functionName: "isApprovedForAll", args: [seller, CONDUIT] } as any);
      if (!approved) approvalTx = { to: CONTRACT, value: "0", data: encodeFunctionData({ abi: [{ type: "function", name: "setApprovalForAll", stateMutability: "nonpayable", inputs: [{ type: "address" }, { type: "bool" }], outputs: [] }] as any, functionName: "setApprovalForAll", args: [CONDUIT, true] }) };
    } catch {}
    return json({ status: "ready", tokenId: Number(tokenId), price, days: Number(days),
      feeEth: Number(feeAmount) / 1e18, netEth: Number(sellerAmount) / 1e18, feeBps,
      protocolAddress, chain: CHAIN_NAME, parameters, approvalTx });
  } catch (e) { return err(e); }
}
