import { ownersMap, json, err } from "@/lib/server";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const m = await ownersMap(); const counts = new Map<string, number>();
    m.forEach((o) => counts.set(o, (counts.get(o) || 0) + 1));
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([address, count]) => ({ address, count }));
    return json({ status: "ready", totalHolders: counts.size, top, updatedAt: new Date().toISOString() });
  } catch (e) { return err(e); }
}
