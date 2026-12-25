import { db } from "@/db";
import { teams, traces, prompts, orders, jobs, shadows } from "@/db/schema";
import { and, desc, eq, inArray } from "drizzle-orm";
import {
  clean,
  demo,
  digest,
  key,
  options,
  providers,
  provision,
  seed,
} from "@/lib/core";
import { call, evaluate } from "@/lib/evaluate";
import { after } from "next/server";
const json = Response.json;
const allowed = (r: Request) =>
  process.env.TOMATO_ADMIN_KEY
    ? r.headers.get("authorization") ===
      "Bearer " + process.env.TOMATO_ADMIN_KEY
    : demo;
export async function GET(r: Request) {
  if (!allowed(r))
    return json({ error: "Admin key required" }, { status: 401 });
  await seed();
  const [ts, events, versions, runs, items, shadowRows] = await Promise.all([
    db.select().from(teams),
    db.select().from(traces).orderBy(desc(traces.time)).limit(5000),
    db.select().from(prompts).orderBy(desc(prompts.version)),
    db.select().from(jobs).orderBy(desc(jobs.time)).limit(40),
    db.select().from(orders),
    db.select().from(shadows).orderBy(desc(shadows.time)).limit(500),
  ]);
  const shadowReport = Object.values(
    shadowRows.reduce(
      (map, row) => {
        const key = `${row.primaryModel} -> ${row.shadowModel}`;
        const current = map[key] || {
          comparison: key,
          primaryModel: row.primaryModel,
          shadowModel: row.shadowModel,
          count: 0,
          errors: 0,
          latency: 0,
          cost: 0,
          similarity: 0,
        };
        current.count++;
        if (row.status >= 400) current.errors++;
        current.latency += row.latency;
        current.cost += row.cost;
        current.similarity += row.similarity;
        map[key] = current;
        return map;
      },
      {} as Record<string, any>,
    ),
  ).map((row: any) => ({
    ...row,
    errorRate: (row.errors * 100) / row.count,
    avgLatency: Math.round(row.latency / row.count),
    avgCost: row.cost / row.count,
    avgSimilarity: row.similarity / row.count,
  }));
  const experiments = Object.values(
    events.reduce(
      (map, row) => {
        if (!row.route.includes("·ab:")) return map;
        const key = `${row.route}|${row.model}`;
        const current = map[key] || {
          route: row.route,
          model: row.model,
          count: 0,
          errors: 0,
          latency: 0,
          cost: 0,
        };
        current.count++;
        if (row.status >= 400) current.errors++;
        current.latency += row.latency;
        current.cost += row.cost;
        map[key] = current;
        return map;
      },
      {} as Record<string, any>,
    ),
  ).map((row: any) => ({
    ...row,
    errorRate: (row.errors * 100) / row.count,
    avgLatency: Math.round(row.latency / row.count),
    avgCost: row.cost / row.count,
  }));
  return json({
    teams: ts
      .map(({ key, requests, ...t }) => t)
      .sort((a, b) => a.name.localeCompare(b.name)),
    events,
    versions,
    runs: runs.map((r) => ({ ...r, data: (r.data as any).dataset ?? r.data })),
    items,
    shadows: shadowRows,
    shadowReport,
    experiments,
    demo,
    providers: providers.map(({ name, model }) => ({ name, model })),
  });
}
export async function POST(r: Request) {
  if (!allowed(r)) return json({ error: "Unauthorized" }, { status: 401 });
  await seed();
  const x = await r.json();
  const where = eq(teams.id, x.team);
  switch (x.action) {
    case "create": {
      const { api_key } = await provision(x);
      return json({ api_key });
    }
    case "rotate": {
      const api_key = key();
      await db
        .update(teams)
        .set({ key: digest(api_key), requests: [] })
        .where(where);
      return json({ api_key });
    }
    case "update":
      await db.update(teams).set(options(x)).where(where);
      break;
    case "prompt": {
      const name = clean(x.name.trim());
      const list = await db
        .select()
        .from(prompts)
        .where(eq(prompts.name, name));
      await db.insert(prompts).values({
        name,
        body: clean(x.body),
        version: list.length + 1,
        live: !list.length,
      });
      break;
    }
    case "promote":
      await db.transaction(async (tx) => {
        await tx
          .update(prompts)
          .set({ live: false })
          .where(eq(prompts.name, x.name));
        await tx
          .update(prompts)
          .set({ live: true })
          .where(eq(prompts.id, x.id));
      });
      break;
    case "eval": {
      const versions = await db
        .select()
        .from(prompts)
        .where(eq(prompts.name, x.name))
        .orderBy(desc(prompts.version))
        .limit(2);
      if (versions.length < 2)
        return json({ error: "Save two versions first" });
      const data = clean(x.data)
        .split("\n")
        .filter(Boolean)
        .map((row) => row.split("|").map((s) => s.trim()));
      if (!data.length || data.length > 30 || data.some((d) => d.length !== 2))
        return json({
          error: "Use input | expected, one pair per line (1–30).",
        });
      const [job] = await db
        .insert(jobs)
        .values({
          name: x.name,
          status: "Queued",
          data: { dataset: data, versions, team: x.team },
        })
        .returning();
      if (process.env.TOMATO_EXTERNAL_WORKER !== "true")
        after(() => evaluate(job.id, x.team, versions, data));
      break;
    }
    case "play":
      return call(
        x.team,
        "Playground",
        [{ role: "user", content: x.input }],
        x.model,
      );
    case "reset":
      await db
        .update(orders)
        .set({ state: "Delivered" })
        .where(eq(orders.id, "1042"));
      break;
    case "agent": {
      const id = String(x.input).match(/\b\d{4}\b/)?.[0];
      if (!id) return json({ error: "Include a four-digit order number." });
      const steps = [];
      const messages: any[] = [
        {
          role: "system",
          content:
            "Resolve refund requests. Always call lookup_order first. Call refund_order for Delivered or Cancelled orders only. Reply concisely with outcome and amount in INR. Never claim success without tool confirmation.",
        },
        { role: "user", content: x.input },
      ];
      const tools = ["lookup_order", "refund_order"].map((name) => ({
        type: "function",
        function: {
          name,
          parameters: {
            type: "object",
            properties: { order_id: { type: "string" } },
            required: ["order_id"],
          },
        },
      }));
      let checked = false;
      for (let i = 0; i < 5; i++) {
        const response = await call(
          x.team,
          "Refund agent",
          messages,
          "auto",
          tools,
        );
        const result = await response.json();
        if (!response.ok) return json({ error: result.error.message });
        const msg = result.choices[0].message;
        messages.push(msg);
        if (!msg.tool_calls?.length)
          return json({ steps, answer: msg.content });
        for (const c of msg.tool_calls) {
          const name = c.function.name;
          if (String(JSON.parse(c.function.arguments).order_id) !== id)
            return json({ error: "Order mismatch" });
          if (name === "refund_order" && checked)
            await db
              .update(orders)
              .set({ state: "Refunded" })
              .where(
                and(
                  eq(orders.id, id),
                  inArray(orders.state, ["Delivered", "Cancelled"]),
                ),
              );
          const [order] = await db
            .select()
            .from(orders)
            .where(eq(orders.id, id));
          if (name === "lookup_order") checked = true;
          steps.push({ name, order });
          messages.push({
            role: "tool",
            tool_call_id: c.id,
            content: JSON.stringify(order || { state: "not found" }),
          });
        }
      }
      return json({ error: "Tool step limit reached" });
    }
  }
  return json({ ok: true });
}
