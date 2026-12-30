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
    // Include EVERY required collection fee (marketplace + creator) exactly as
    // OpenSea reports them, so a creator fee set on OpenSea is honoured here too.
    const fees = (col.fees || []).filter((f: any) => f.required && Number(f.fee) > 0 && f.recipient);
    const feeBps = fees.reduce((a: number, f: any) => a + Math.round(Number(f.fee) * 100), 0);
    const total = parseEther(String(price));
    const feeParts = fees.map((f: any) => ({ bps: Math.round(Number(f.fee) * 100), recipient: f.recipient,
      amount: (total * BigInt(Math.round(Number(f.fee) * 100))) / 10000n }));
    const feeAmount = feeParts.reduce((a: bigint, f: any) => a + f.amount, 0n);
    const sellerAmount = total - feeAmount;
    const now = Math.floor(Date.now() / 1000);
    const consideration: any[] = [{ itemType: 0, token: ZERO, identifierOrCriteria: "0", startAmount: sellerAmount.toString(), endAmount: sellerAmount.toString(), recipient: seller }];
    for (const f of feeParts) if (f.amount > 0n) consideration.push({ itemType: 0, token: ZERO, identifierOrCriteria: "0", startAmount: f.amount.toString(), endAmount: f.amount.toString(), recipient: f.recipient });
    let counter = "0";
    try {
      const c = await pub.readContract({ address: protocolAddress, abi: [{ type: "function", name: "getCounter", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] }] as any, functionName: "getCounter", args: [seller] } as any);
      counter = String(c);
    } catch {}
    const parameters = {
      offerer: seller, zone: listingsJ.listings?.[0]?.protocol_data?.parameters?.zone || "0x000056f7000000ece9003ca63978907a00ffd100", zoneHash: listingsJ.listings?.[0]?.protocol_data?.parameters?.zoneHash || ("0x" + "0".repeat(64)),
      startTime: String(now), endTime: String(now + Number(days) * 86400),
      orderType: listingsJ.listings?.[0]?.protocol_data?.parameters?.orderType ?? 2, salt: String(BigInt("0x" + Math.random().toString(16).slice(2).padEnd(16, "0"))),
      conduitKey: listingsJ.listings?.[0]?.protocol_data?.parameters?.conduitKey || CONDUIT_KEY, counter,
      offer: [{ itemType: 2, token: CONTRACT, identifierOrCriteria: String(tokenId), startAmount: "1", endAmount: "1" }],
      consideration, totalOriginalConsiderationItems: consideration.length,
    };
    // Resolve the REAL conduit for this conduitKey via ConduitController —
    // approving the generic conduit left listings failing validation
    // ("ERC721 conduit not approved", 2026-12-30).
    let conduit = CONDUIT;
    try {
      const [addr] = await pub.readContract({ address: "0x00000000F9490004C11Cef243f5400493c00Ad63",
        abi: [{ type: "function", name: "getConduit", stateMutability: "view", inputs: [{ type: "bytes32" }],
          outputs: [{ type: "address" }, { type: "bool" }] }] as any,
        functionName: "getConduit", args: [parameters.conduitKey] } as any) as any;
      if (addr && addr !== ZERO) conduit = addr;
    } catch {}
    let approvalTx = null;
    try {
      const approved = await pub.readContract({ address: CONTRACT, abi: [{ type: "function", name: "isApprovedForAll", stateMutability: "view", inputs: [{ type: "address" }, { type: "address" }], outputs: [{ type: "bool" }] }] as any, functionName: "isApprovedForAll", args: [seller, conduit] } as any);
      if (!approved) approvalTx = { to: CONTRACT, value: "0", data: encodeFunctionData({ abi: [{ type: "function", name: "setApprovalForAll", stateMutability: "nonpayable", inputs: [{ type: "address" }, { type: "bool" }], outputs: [] }] as any, functionName: "setApprovalForAll", args: [conduit, true] }) };
    } catch {}
    return json({ status: "ready", tokenId: Number(tokenId), price, days: Number(days),
      feeEth: Number(feeAmount) / 1e18, netEth: Number(sellerAmount) / 1e18, feeBps, fees: feeParts.map((f:any)=>({percent:f.bps/100, recipient:f.recipient})),
      protocolAddress, chain: CHAIN_NAME, parameters, approvalTx });
  } catch (e) { return err(e); }
}
