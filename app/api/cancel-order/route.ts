import { json } from "@/lib/server";
export const dynamic = "force-dynamic";
// Cancellation is an on-chain Seaport cancel() signed by the maker; the client
// builds it from the order hash. This route only echoes validated input.
export async function POST(req: Request) {
  const { orderHash, protocolAddress } = await req.json().catch(() => ({}));
  if (!orderHash || !protocolAddress) return json({ status: "invalid", error: "orderHash and protocolAddress required" }, 400);
  return json({ status: "ready", orderHash, protocolAddress });
}
