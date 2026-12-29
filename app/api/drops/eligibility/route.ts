import { os, holdingsOf, json } from "@/lib/server";
import { isAddress, recoverMessageAddress, getAddress } from "viem";
export const dynamic = "force-dynamic";

// Eligibility checker via OpenSea wallet auth (docs.opensea.io/reference/auth):
// SIWE nonce -> wallet signs exact opensea.io message -> siwe/verify sets session
// cookies -> POST /auth/tokens creates scoped PAT (read:eligibility) ->
// POST /auth/tokens/exchange mints wallet JWT -> GET /drops/{slug}/eligibility
// with API key + Bearer JWT. PAT/JWT/cookies stay server-side, used once, discarded.
const pending = new Map<string, { address: string; issuedAt: string; expires: number }>();
const STATEMENT = "Click to sign in and accept the Platform Terms of Service (https://opensea.io/tos) and Privacy Policy (https://opensea.io/privacy).";

function siweMessage(address: string, nonce: string, issuedAt: string) {
  return `opensea.io wants you to sign in with your Ethereum account:\n${address}\n\n${STATEMENT}\n\nURI: https://opensea.io\nVersion: 1\nChain ID: 1\nNonce: ${nonce}\nIssued At: ${issuedAt}`;
}

async function osRaw(path: string, init: RequestInit = {}) {
  const r = await fetch(`https://api.opensea.io/api/v2${path}`, {
    ...init, cache: "no-store",
    headers: { accept: "application/json", "content-type": "application/json", ...(init.headers || {}) },
  } as any);
  const text = await r.text();
  let j: any; try { j = JSON.parse(text); } catch { j = { raw: text }; }
  return { r, j };
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  try {
    if (body.action === "challenge") {
      if (!isAddress(body.address || "")) return json({ status: "invalid", error: "Invalid address" }, 400);
      const address = getAddress(body.address);
      const count = (await holdingsOf(address)).length;
      if (count < 3) return json({ status: "locked", count, needed: 3 });
      const { r, j } = await osRaw("/auth/siwe/nonce", { method: "POST", body: "{}" });
      const nonce = j.nonce || j?.data?.nonce;
      if (!r.ok || !nonce) return json({ status: "unavailable", error: "OpenSea sign-in unavailable right now." });
      const issuedAt = new Date().toISOString();
      pending.set(nonce, { address: address.toLowerCase(), issuedAt, expires: Date.now() + 5 * 60e3 });
      return json({ status: "ready", nonce, message: siweMessage(address, nonce, issuedAt) });
    }
    if (body.action === "check") {
      const { slug, address, nonce, signature } = body;
      if (!slug || !isAddress(address || "") || !nonce || !signature)
        return json({ status: "invalid", error: "Missing slug, address, nonce or signature" }, 400);
      const p = pending.get(nonce); pending.delete(nonce);
      if (!p || p.expires < Date.now() || p.address !== String(address).toLowerCase())
        return json({ status: "expired", error: "Challenge expired — try again." });
      const checksummed = getAddress(address);
      const message = siweMessage(checksummed, nonce, p.issuedAt);
      const rec = await recoverMessageAddress({ message, signature }).catch(() => null);
      if (!rec || rec.toLowerCase() !== p.address)
        return json({ status: "invalid", error: "Signature does not match the connected wallet." });
      // 1) SIWE verify -> session cookies
      const verify = await osRaw("/auth/siwe/verify", { method: "POST", body: JSON.stringify({
        message: { domain: "opensea.io", address: checksummed, statement: STATEMENT, uri: "https://opensea.io",
          version: "1", chainId: "1", nonce, issuedAt: p.issuedAt, accountType: "Ethereum" },
        signature, chainArch: "EVM" }) });
      const cookies = (verify.r.headers.getSetCookie?.() || []).map((c: string) => c.split(";")[0]).join("; ");
      if (!verify.r.ok || !cookies)
        return json({ status: "unavailable", error: "OpenSea couldn't verify the signature — check eligibility on OpenSea instead." });
      // 2) Scoped PAT (read:eligibility only, 1 day)
      const patRes = await osRaw("/auth/tokens", { method: "POST", headers: { cookie: cookies },
        body: JSON.stringify({ label: "chibi-realm-eligibility", scopes: ["read:eligibility"], expiresInDays: 1 }) });
      const pat = patRes.j.token || patRes.j.pat || patRes.j.accessToken || patRes.j?.data?.token;
      if (!patRes.r.ok || !pat)
        return json({ status: "unavailable", error: "OpenSea eligibility token couldn't be created — check on OpenSea instead." });
      // 3) Exchange PAT -> wallet JWT
      const ex = await osRaw("/auth/tokens/exchange", { method: "POST",
        body: JSON.stringify({ subjectToken: pat, subjectTokenType: "ACCESS_TOKEN" }) });
      const jwt = ex.j.accessToken;
      if (!ex.r.ok || !jwt)
        return json({ status: "unavailable", error: "OpenSea eligibility session couldn't start — check on OpenSea instead." });
      // 4) Eligibility (API key via os() + Bearer JWT)
      const elig = await os(`/drops/${encodeURIComponent(slug)}/eligibility`,
        { headers: { authorization: `Bearer ${jwt}` } }, 0);
      const stages = (elig.stages || []).map((s: any) => ({
        stageUuid: s.stage_uuid, eligible: !!s.is_eligible,
        mintsRemaining: s.mints_remaining ?? null,
        maxTotalMintable: s.max_total_mintable_by_wallet ?? null,
        priceWei: s.price ?? null,
      }));
      return json({ status: "ready", slug, address: checksummed,
        eligible: stages.some((s: any) => s.eligible), stages });
    }
    return json({ status: "invalid", error: "Unknown action" }, 400);
  } catch (e: any) {
    return json({ status: "unavailable", error: "Couldn't verify eligibility right now — check on OpenSea instead." });
  }
}
