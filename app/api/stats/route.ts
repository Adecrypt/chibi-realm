import { os, SLUG, json, err, recordSnapshot } from "@/lib/server";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const [stats, col] = await Promise.all([
      os(`/collections/${SLUG}/stats`),
      os(`/collections/${SLUG}`).catch(() => ({})),
    ]);
    const t = stats.total || {};
    const out = {
      status: "ready",
      floor: t.floor_price ?? null, floorSymbol: t.floor_price_symbol || "ETH",
      owners: t.num_owners ?? null, supply: col.total_supply ?? 1111,
      volume: t.volume ?? null, sales: t.sales ?? null,
      banner: col.banner_image_url || null, image: col.image_url || null,
      description: col.description || null, updatedAt: new Date().toISOString(),
    };
    recordSnapshot({ at: out.updatedAt, floor: out.floor, owners: out.owners, volume: out.volume });
    return json(out);
  } catch (e) { return err(e); }
}
