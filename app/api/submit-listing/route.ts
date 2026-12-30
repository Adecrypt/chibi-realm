import { os, CHAIN_NAME, json, err } from "@/lib/server";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  try {
    const { parameters, signature, protocolAddress } = await req.json();
    if (!parameters || !signature || !protocolAddress) return json({ status: "invalid", error: "Missing fields" }, 400);
    const j = await os(`/orders/${CHAIN_NAME}/${protocolAddress}/listings`, { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify({ parameters, signature, protocol_address: protocolAddress }) });
    return json({ status: "ready", order: j.order || j });
  } catch (e) { return err(e); }
}
