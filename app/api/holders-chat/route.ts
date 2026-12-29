import { makeChallenge, verifyChallenge, holdingsOf, json } from "@/lib/server";
import { isAddress } from "viem";
export const dynamic = "force-dynamic";
const attempts = new Map<string, number[]>();
function rateLimited(ip: string) {
  const now = Date.now(); const arr = (attempts.get(ip) || []).filter((t) => now - t < 60e3);
  arr.push(now); attempts.set(ip, arr); return arr.length > 10;
}
export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for") || "unknown";
  if (rateLimited(ip)) return json({ status: "rate-limited", error: "Too many attempts, wait a minute." }, 429);
  const body = await req.json().catch(() => ({}));
  if (body.action === "challenge") {
    if (!isAddress(body.address || "")) return json({ status: "invalid", error: "Invalid address" }, 400);
    return json({ status: "ready", ...makeChallenge(body.address) });
  }
  if (body.action === "verify") {
    const addr = await verifyChallenge(body.nonce || "", body.signature || "");
    if (!addr) return json({ status: "invalid-signature", error: "Signature could not be verified or challenge expired." }, 401);
    const count = (await holdingsOf(addr)).length;
    if (count < 1) return json({ status: "not-holder", count });
    const url = process.env.HOLDERS_CHAT_URL;
    if (!url) return json({ status: "not-configured", count, error: "Holders chat link is not configured on the server yet." });
    return json({ status: "ready", count, joinUrl: url });
  }
  return json({ status: "invalid", error: "Unknown action" }, 400);
}
