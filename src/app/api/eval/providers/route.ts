import { hooks, providers } from "@/lib/core";
export function GET() {
  return hooks
    ? Response.json({ providers: providers.map((p) => p.name) })
    : new Response(null, { status: 404 });
}
