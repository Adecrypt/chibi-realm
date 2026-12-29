import { holdingsOf, census, pub, json, err } from "@/lib/server";
import { formatEther, isAddress } from "viem";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const address = new URL(req.url).searchParams.get("address") || "";
  if (!isAddress(address)) return json({ status: "invalid", error: "Invalid address" }, 400);
  try {
    const [ids, cen, bal] = await Promise.all([holdingsOf(address), census().catch(() => null),
      pub.getBalance({ address: address as any }).catch(() => null)]);
    const byId = new Map((cen?.tokens || []).map((t) => [t.id, t]));
    return json({ status: "ready", address, count: ids.length, ethBalance: bal !== null ? Number(formatEther(bal)) : null,
      tokens: ids.map((id) => byId.get(id) || { id, name: `Chibi Realm #${id}`, image: null, traits: [], score: null, rank: null }) });
  } catch (e) { return err(e); }
}
