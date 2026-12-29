import { os, SLUG, json, err, floorHistory } from "@/lib/server";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const [col, hist] = await Promise.all([os(`/collections/${SLUG}`).catch(() => ({})), floorHistory()]);
    return json({ status: "ready", banner: col.banner_image_url || null, image: col.image_url || null, fees: col.fees || [], floorHistory: hist });
  } catch (e) { return err(e); }
}
