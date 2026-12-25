import { db } from "@/db";
import { jobs, prompts } from "@/db/schema";
import { providers, render } from "./core";
import { gateway } from "./gateway";
import { and, eq } from "drizzle-orm";
export function call(
  team: string,
  source: string,
  messages: any[],
  model = "auto",
  tools?: any,
) {
  if (process.env.TOMATO_GATEWAY_URL) {
    if (!process.env.TOMATO_SERVICE_TOKEN)
      throw new Error("Service token required");
    return fetch(
      new URL("/v1/chat/completions", process.env.TOMATO_GATEWAY_URL),
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Tomato-Team": team,
          "X-Tomato-Source": source,
          Authorization: "Bearer " + process.env.TOMATO_SERVICE_TOKEN,
        },
        body: JSON.stringify({ model, messages, tools }),
      },
    );
  }
  return gateway(
    new Request("http://internal/v1/chat/completions", {
      method: "POST",
      body: JSON.stringify({ model, messages, tools }),
    }),
    { team, source },
  );
}
export async function evaluate(
  id: string,
  team: string,
  versions: (typeof prompts.$inferSelect)[],
  dataset: string[][],
) {
  const results = [];
  try {
    const [claimed] = await db
      .update(jobs)
      .set({ status: "Running" })
      .where(and(eq(jobs.id, id), eq(jobs.status, "Queued")))
      .returning();
    if (!claimed) return;
    for (const v of versions)
      for (const p of providers) {
        let correct = 0,
          cost = 0,
          ms = 0,
          errors = 0;
        for (const [input, expected] of dataset) {
          const start = Date.now();
          const r = await call(
            team,
            "Eval",
            [{ role: "user", content: render(v.body, { input }) }],
            p.model,
          );
          ms += Date.now() - start;
          cost += Number(r.headers.get("x-tomato-cost-inr"));
          const reply = await r.json();
          if (!r.ok || reply.model !== p.model) errors++;
          else if (
            reply.choices[0].message.content.trim().toLowerCase() ===
            expected.toLowerCase()
          )
            correct++;
        }
        results.push({
          version: v.version,
          model: p.model,
          accuracy: Math.round((correct * 100) / dataset.length),
          latency: Math.round(ms / dataset.length),
          cost,
          errors,
        });
      }
    await db
      .update(jobs)
      .set({ results, status: "Completed" })
      .where(eq(jobs.id, id));
  } catch {
    await db.update(jobs).set({ status: "Failed" }).where(eq(jobs.id, id));
  }
}
