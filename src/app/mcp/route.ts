import { db } from "@/db";
import { traces } from "@/db/schema";
import { and, desc, gte, lt, sum } from "drizzle-orm";
import { demo } from "@/lib/core";
const tool = {
  name: "team_spend",
  description:
    "Rank teams by total gateway spend in INR for a calendar day in India. Defaults to yesterday.",
  inputSchema: {
    type: "object",
    properties: {
      day: { type: "string", description: "YYYY-MM-DD, today, or yesterday" },
    },
    additionalProperties: false,
  },
};
export function GET() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
export async function POST(r: Request) {
  const origin = r.headers.get("origin");
  if (origin && origin !== new URL(r.url).origin)
    return new Response(null, { status: 403 });
  const key = process.env.TOMATO_MCP_KEY || process.env.TOMATO_ADMIN_KEY;
  if (key ? r.headers.get("authorization") !== "Bearer " + key : !demo)
    return new Response(null, { status: 401 });
  const { method, id, params } = await r.json();
  const result = (result: any) => Response.json({ id, jsonrpc: "2.0", result });
  const error = (code: number, message: string) =>
    Response.json({ id, jsonrpc: "2.0", error: { code, message } });
  if (id === undefined) return new Response(null, { status: 202 });
  if (method === "initialize")
    return result({
      protocolVersion: "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: "tomato-spend", version: "1.0.0" },
    });
  if (method === "tools/list") return result({ tools: [tool] });
  if (method === "ping") return result({});
  if (method !== "tools/call") return error(-32601, "Unknown method");
  if (params?.name !== tool.name) return error(-32602, "Unknown tool");
  const day = params.arguments?.day || "yesterday";
  const date = ["today", "yesterday"].includes(day)
    ? new Date(Date.now() + 19800000 - (day === "today" ? 0 : 86400000))
        .toISOString()
        .slice(0, 10)
    : day;
  const start = Date.parse(date + "T00:00:00+05:30");
  if (!Number.isFinite(start)) return error(-32602, "Invalid date");
  const total = sum(traces.cost);
  const rows = await db
    .select({ team: traces.team, inr: total })
    .from(traces)
    .where(and(gte(traces.time, start), lt(traces.time, start + 86400000)))
    .groupBy(traces.team)
    .orderBy(desc(total));
  return result({
    content: [{ type: "text", text: JSON.stringify({ date, rows }) }],
  });
}
