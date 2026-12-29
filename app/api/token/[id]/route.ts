import { census, json, err, CONTRACT, CHAIN_NAME, os } from "@/lib/server";
export const dynamic = "force-dynamic";
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const n = Number(id);
  if (!Number.isInteger(n) || n < 1 || n > 1111) return json({ status: "invalid", error: "Token must be 1–1,111" }, 400);
  try {
    const cen = await census().catch(() => null);
    const t = cen?.tokens.find((x) => x.id === n);
    if (t) return json({ status: "ready", token: t });
    const j = await os(`/chain/${CHAIN_NAME}/contract/${CONTRACT}/nfts/${n}`, {}, 3600);
    const nft = j.nft || j;
    return json({ status: "ready", token: { id: n, name: nft.name || `Chibi Realm #${n}`, description: nft.description || null, image: nft.image_url || null, traits: (nft.traits || []).map((x: any) => ({ type: String(x.trait_type), value: String(x.value) })), score: null, rank: null } });
  } catch (e) { return err(e); }
}
