import { os, holdingsOf, json } from "@/lib/server";
import { isAddress, recoverMessageAddress, getAddress } from "viem";
export const dynamic = "force-dynamic";

// Eligibility checker via OpenSea wallet auth (docs.opensea.io/reference/auth,
// cross-checked against @opensea/sdk OpenSeaAuth source, 2026-12-30):
// SIWE nonce -> wallet signs exact opensea.io message -> siwe/verify sets
// access_token + refresh_token session cookies -> POST /auth/tokens creates
// scoped PAT (read:eligibility, expiresInDays 1) -> POST /auth/tokens/exchange
// {subjectToken, subjectTokenType:"ACCESS_TOKEN"} mints wallet JWT ->
// GET /drops/{slug}/eligibility with x-api-key + Bearer JWT.
// PAT/JWT/cookies stay server-side, used once, PAT revoked after use.
//
// Failure diagnostics: each step logs HTTP status + OpenSea error message
// (never tokens/cookies/signatures) and returns {step, httpStatus} so the
// failing step is visible in the response/Vercel logs; UI copy stays honest.
const pending = new Map<string, { address: string; issuedAt: string; expires: number }>();
const STATEMENT = "Click to sign in and accept the Platform Terms of Service (https://opensea.io/tos) and Privacy Policy (https://opensea.io/privacy).";
const SESSION_COOKIES = ["access_token", "refresh_token"];

function siweMessage(address: string, nonce: string, issuedAt: string) {
  return `opensea.io wants you to sign in with your Ethereum account:\n${address}\n\n${STATEMENT}\n\nURI: https://opensea.io\nVersion: 1\nChain ID: 1\nNonce: ${nonce}\nIssued At: ${issuedAt}`;
}

async function osRaw(path: string, init: RequestInit = {}) {
  const r = await fetch(`https://api.opensea.io/api/v2${path}`, {
    ...init, cache: "no-store",
    headers: { accept: "application/json", "content-type": "application/json", ...(process.env.OPENSEA_API_KEY ? { "x-api-key": process.env.OPENSEA_API_KEY } : {}), ...(init.headers || {}) },
  } as any);
  const text = await r.text();
  let j: any; try { j = JSON.parse(text); } catch { j = { raw: text }; }
  return { r, j };
}

// Extract ONLY the session cookies (SDK behaviour). Forwarding every
// Set-Cookie (Cloudflare etc., possible empty/deletion duplicates) can
// break PAT creation; last value per name wins, both are required.
function sessionCookies(headers: Headers): string | null {
  const raw = (headers as any).getSetCookie?.() || [];
  const jar = new Map<string, string>();
  for (const c of raw) {
    const pair = String(c).split(";")[0];
    const eq = pair.indexOf("=");
    if (eq < 0) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    if (SESSION_COOKIES.includes(name) && value) jar.set(name, value);
  }
  if (!jar.has("access_token") || !jar.has("refresh_token")) return null;
  return [...jar].map(([n, v]) => `${n}=${v}`).join("; ");
}

function errMsg(j: any): string {
  const m = j?.error?.message || j?.errors?.[0] || j?.detail || j?.message || "";
  return String(m).slice(0, 300);
}

function fail(step: string, httpStatus: number, j: any, error: string) {
  console.error(`[eligibility] step=${step} http=${httpStatus} opensea=${errMsg(j) || "(no message)"}`);
  return json({ status: "unavailable", step, httpStatus, error });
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
      if (!r.ok || !nonce)
        return fail("nonce", r.status, j, "OpenSea sign-in unavailable right now.");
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
      const cookies = sessionCookies(verify.r.headers);
      if (!verify.r.ok || !cookies)
        return fail("verify", verify.r.status, verify.j,
          "OpenSea couldn't verify the signature — check eligibility on OpenSea instead.");
      // 2) Scoped PAT (read:eligibility only, 1 day). Unique label per
      // attempt, mirroring the SDK (opensea-sdk-<timestamp>): a static
      // label can collide with a PAT from an earlier attempt.
      // Clean up one-use tokens from earlier attempts (25-token account cap):
      try {
        const list = await osRaw("/auth/tokens", { headers: { cookie: cookies } });
        const toks = list.j.tokens || list.j.data || list.j.items || list.j.pats || (Array.isArray(list.j) ? list.j : []);
        console.error(`[eligibility] token-list http=${list.r.status} count=${toks.length} keys=${Object.keys(list.j||{}).join(",")} labels=${toks.map((t:any)=>String(t.label||t.name||"?").slice(0,40)).join("|")}`);
        for (const t of toks) {
          const label = t.label || t.name || "";
          const id = t.id || t.tokenId || t.uuid;
          const scopes = t.scopes || t.scope || [];
          const ours = String(label).startsWith("chibi-realm") || (Array.isArray(scopes) && scopes.length===1 && scopes[0]==="read:eligibility");
          if (id && ours)
            await osRaw(`/auth/tokens/${encodeURIComponent(id)}`, { method: "DELETE", headers: { cookie: cookies } }).catch(() => {});
        }
      } catch {}
      const patRes = await osRaw("/auth/tokens", { method: "POST", headers: { cookie: cookies },
        body: JSON.stringify({ label: `chibi-realm-eligibility-${Date.now()}`,
          scopes: ["read:eligibility"], expiresInDays: 1 }) });
      const pat = patRes.j.token || patRes.j.pat || patRes.j.accessToken ||
        patRes.j?.data?.token || patRes.j?.data?.pat || patRes.j?.token?.token;
      const patId = patRes.j.id || patRes.j?.data?.id || patRes.j.tokenId || patRes.j?.data?.tokenId || patRes.j.uuid;
      if (!patRes.r.ok || !pat)
        return fail("pat", patRes.r.status, patRes.j,
          "OpenSea eligibility token couldn't be created — check on OpenSea instead.");
      try {
        // 3) Exchange PAT -> wallet JWT
        const ex = await osRaw("/auth/tokens/exchange", { method: "POST",
          body: JSON.stringify({ subjectToken: pat, subjectTokenType: "ACCESS_TOKEN" }) });
        const jwt = ex.j.accessToken || ex.j?.data?.accessToken;
        if (!ex.r.ok || !jwt)
          return fail("exchange", ex.r.status, ex.j,
            "OpenSea eligibility session couldn't start — check on OpenSea instead.");
        // 4) Eligibility (API key via os() + Bearer JWT)
        let elig: any;
        try {
          elig = await os(`/drops/${encodeURIComponent(slug)}/eligibility`,
            { headers: { authorization: `Bearer ${jwt}` } }, 0);
        } catch (e: any) {
          return fail("eligibility", e?.status || 0, e?.body,
            "Couldn't verify eligibility right now — check on OpenSea instead.");
        }
        const stages = (elig.stages || []).map((s: any) => ({
          stageUuid: s.stage_uuid, eligible: !!s.is_eligible,
          mintsRemaining: s.mints_remaining ?? null,
          maxTotalMintable: s.max_total_mintable_by_wallet ?? null,
          priceWei: s.price ?? null,
        }));
        return json({ status: "ready", slug, address: checksummed,
          eligible: stages.some((s: any) => s.eligible), stages });
      } finally {
        // Revoke the one-use PAT so attempts don't accumulate on the
        // holder's OpenSea account (best-effort, session-cookie auth).
        if (patId) osRaw(`/auth/tokens/${encodeURIComponent(patId)}`,
          { method: "DELETE", headers: { cookie: cookies } }).catch(() => {});
      }
    }
    return json({ status: "invalid", error: "Unknown action" }, 400);
  } catch (e: any) {
    console.error(`[eligibility] step=exception ${String(e?.message || e).slice(0, 300)}`);
    return json({ status: "unavailable", step: "exception", httpStatus: 0,
      error: "Couldn't verify eligibility right now — check on OpenSea instead." });
  }
}
