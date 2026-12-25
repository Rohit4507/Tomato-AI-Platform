import { hooks, provision } from "@/lib/core";
export async function POST(r: Request) {
  if (!hooks) return new Response(null, { status: 404 });
  const { api_key } = await provision((await r.json().catch(() => ({}))) || {});
  return Response.json({ api_key });
}
