import { os, holdingsOf, json, err } from "@/lib/server";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const address = new URL(req.url).searchParams.get("address") || "";
  try {
    const count = address ? (await holdingsOf(address)).length : 0;
    if (count < 3) return json({ status: "locked", count, needed: 3 });
    const j = await os(`/drops?type=upcoming`, {}, 300);
    const drops = (j.drops || []).map((d: any) => ({
      slug: d.collection_slug || d.slug, name: d.collection_name || d.name || d.collection_slug,
      image: d.image_url || d.banner_image_url || null, chain: d.chain || null,
      stages: (d.stages || d.drop_stages || []).map((s: any) => ({
        label: s.stage_type || s.label || s.name, start: s.start_time || s.startTime, end: s.end_time || s.endTime,
        price: s.price?.amount ?? s.price ?? null, currency: s.price?.currency || "ETH",
        maxPerWallet: s.max_per_wallet ?? s.maxPerWallet ?? null, supply: s.supply ?? null,
      })),
      url: d.collection_slug ? `https://opensea.io/collection/${d.collection_slug}` : "https://opensea.io/drops",
    }));
    return json({ status: "ready", count, drops });
  } catch (e: any) {
    // Honest degrade: gate passed but OpenSea drops unavailable
    return json({ status: "unavailable", error: String(e?.message || e), drops: [] }, 200);
  }
}
