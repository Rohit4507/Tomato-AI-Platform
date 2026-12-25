import { db } from "@/db";
import { teams, orders, prompts } from "@/db/schema";
import { createHash, randomBytes } from "node:crypto";
export const demo =
  process.env.TOMATO_DEMO === "true" &&
  !process.env.OPENAI_API_KEY &&
  !process.env.GROQ_API_KEY;
export const hooks = process.env.TOMATO_EVAL === "true";
export const providers = [
  {
    name: "openai",
    model: "gpt-4o-mini",
    url: "https://api.openai.com/v1",
    key: process.env.OPENAI_API_KEY,
    input: 0.15,
    output: 0.6,
  },
  {
    name: "groq",
    model: "openai/gpt-oss-20b",
    url: "https://api.groq.com/openai/v1",
    key: process.env.GROQ_API_KEY,
    input: 0.075,
    output: 0.3,
  },
].filter((p) => demo || p.key);
export const digest = (s: string) =>
  createHash("sha256").update(s).digest("hex");
export const key = () => `tm_${randomBytes(28).toString("hex")}`;
export function options(x: any) {
  const num = (n: any, d: number, max = 1e12) =>
    Number.isFinite(+n) ? Math.min(max, Math.max(0, +n)) : d;
  return {
    name: clean(
      String(x.name || "Evaluation " + randomBytes(3).toString("hex")),
    ).slice(0, 60),
    rpm: Math.floor(num(x.rpm, 120, 100000)),
    budget: num(x.budget_inr ?? x.budget, 5000),
    limit: Math.floor(num(x.token_budget ?? x.limit, 10000000)),
    blocked: (Array.isArray(x.blocked_topics ?? x.blocked)
      ? (x.blocked_topics ?? x.blocked)
      : []
    )
      .map((s: unknown) => clean(String(s)).trim())
      .filter(Boolean),
    policy: ["fastest", "quality"].includes(x.policy) ? x.policy : "cheapest",
    threshold: num(x.threshold, 0.94, 1),
    ttl: Math.floor(num(x.ttl, 900, 86400)),
  };
}
export async function provision(x: any) {
  const api_key = key();
  const [team] = await db
    .insert(teams)
    .values({ ...options(x), key: digest(api_key) })
    .returning();
  return { team, api_key };
}
let init: Promise<void> | undefined;
export function seed() {
  return (init ??= (async () => {
    await db
      .insert(teams)
      .values(
        ["Customer Support", "Growth", "Payments", "Search", "Logistics"].map(
          (name, i) => ({
            name,
            id: "team" + i,
            key: digest(key()),
            policy: i === 0 ? "quality" : "cheapest",
          }),
        ),
      )
      .onConflictDoNothing();
    await db
      .insert(orders)
      .values(
        ["Delivered", "Cancelled", "In transit"].map((state, i) => ({
          id: String(1042 + i),
          amount: [649, 399, 850][i],
          state,
        })),
      )
      .onConflictDoNothing();
    await db
      .insert(prompts)
      .values(
        [
          "Classify refund eligibility as YES or NO: {{input}}",
          "Reply with just YES for delivered or cancelled orders, NO otherwise. Order status: {{input}}",
        ].map((body, i) => ({
          id: "refund" + i,
          name: "refund-eligibility",
          version: i + 1,
          body,
          live: i === 1,
        })),
      )
      .onConflictDoNothing();
  })());
}
export function clean(s: string) {
  return s
    .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 2406))
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, "[EMAIL]")
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/gi, "[PAN]")
    .replace(/(?<!\d)\d{4}[ -]?\d{4}[ -]?\d{4}(?!\d)/g, "[AADHAAR]")
    .replace(
      /(?<!\d)(?:\+?\d{1,3}[ .-]?)?\(?\d{3,5}\)?[ .-]?\d{3,5}[ .-]?\d{2,4}(?!\d)/g,
      (m) => (m.replace(/\D/g, "").length >= 10 ? "[PHONE]" : m),
    );
}
export function scrub(x: any): any {
  return typeof x === "string"
    ? clean(x)
    : Array.isArray(x)
      ? x.map(scrub)
      : x && typeof x === "object"
        ? Object.fromEntries(
            Object.entries(x).map(([k, v]) => [clean(k), scrub(v)]),
          )
        : x;
}
export function render(body: string, vars: any) {
  return body.replace(/{{(\w+)}}/g, (_, k) => String(vars?.[k] ?? ""));
}
export function embedding(s: string) {
  const words =
    s
      .toLowerCase()
      .replace(/what['’]s/g, "what is")
      .replace(
        /\b(please|could you|can you|tell me|the|a|an|is|what|of|in|to|how do i)\b/g,
        " ",
      )
      .replace(/\b(repayment|reimbursement|money back)\b/g, "refund")
      .replace(/\b(price|fee)\b/g, "cost")
      .replace(/\b(climate|forecast)\b/g, "weather")
      .replace(/\b(purchase)\b/g, "order")
      .match(/[\p{L}\d]+/gu) ?? [];
  return words.length ? words : [s];
}
function sample(s: any): any {
  return (
    s.enum?.[0] ??
    s.const ??
    (s.properties
      ? Object.fromEntries(
          Object.keys(s.properties).map((k) => [k, sample(s.properties[k])]),
        )
      : s.type === "boolean"
        ? true
        : s.type === "array"
          ? []
          : ["number", "integer"].includes(s.type)
            ? 1
            : "example")
  );
}
export function simulate(b: any) {
  const last = b.messages.at(-1),
    q = String(last.content),
    id = q.match(/\b10\d\d\b/)?.[0] || "1042";
  let text = /capital.*france/i.test(q)
    ? "Paris"
    : /YES.*NO/i.test(q)
      ? /delivered$|cancelled$/i.test(q)
        ? "YES"
        : "NO"
      : /2\s*\+\s*2/.test(q)
        ? "4"
        : /refund/i.test(q)
          ? "Delivered and cancelled orders qualify for a refund. Provide your order number to check eligibility."
          : "Hello! This is a simulated gateway response. Connect a provider to generate live answers.";
  let tool = b.tools?.[0]?.function;
  if (last.role === "tool") {
    tool = undefined;
    const r = JSON.parse(q);
    if (["Delivered", "Cancelled"].includes(r.state))
      tool = b.tools?.[1]?.function;
    text =
      r.state === "Refunded"
        ? `Refund confirmed for order #${r.id}. ₹${r.amount} has been refunded to the original payment method.`
        : `Order #${id} is ${r.state || "not found"}. No refund was issued.`;
  }
  if (b.response_format)
    text = JSON.stringify(
      sample(
        b.response_format.json_schema?.schema || { properties: { answer: {} } },
      ),
    );
  const calls =
    tool && b.tool_choice !== "none"
      ? [
          {
            id: "call_" + crypto.randomUUID(),
            type: "function",
            function: {
              name: tool.name,
              arguments: JSON.stringify({
                ...sample(tool.parameters || { properties: {} }),
                ...(tool.name.includes("order") ? { order_id: id } : {}),
              }),
            },
          },
        ]
      : undefined;
  const prompt_tokens = Math.ceil(JSON.stringify(b.messages).length / 4),
    completion_tokens = Math.ceil(
      (calls ? JSON.stringify(calls) : text).length / 4,
    );
  return {
    id: "chatcmpl-" + crypto.randomUUID(),
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: b.model,
    choices: [
      {
        index: 0,
        message: {
          role: "assistant",
          content: calls ? null : text,
          tool_calls: calls,
        },
        finish_reason: calls ? "tool_calls" : "stop",
      },
    ],
    usage: {
      prompt_tokens,
      completion_tokens,
      total_tokens: prompt_tokens + completion_tokens,
    },
  };
}
