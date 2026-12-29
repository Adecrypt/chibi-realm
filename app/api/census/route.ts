import { census, json, err } from "@/lib/server";
export const dynamic = "force-dynamic";
export async function GET() {
  try { const c = await census(); return json({ status: "ready", complete: c.tokens.length >= 1111, indexed: c.tokens.length, total: 1111, tokens: c.tokens, traitCounts: c.traitCounts }); }
  catch (e) { return err(e); }
}
