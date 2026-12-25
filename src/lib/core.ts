import { db } from "@/db";
import { teams, orders, prompts } from "@/db/schema";
import { createHash, randomBytes } from "node:crypto";
export const demo =
  process.env.TOMATO_DEMO === "true" &&
  !process.env.OPENAI_API_KEY &&
  !process.env.GROQ_API_KEY &&
  !process.env.MISTRAL_API_KEY;
export const hooks = process.env.TOMATO_EVAL === "true";
export const providers = [
  {
    name: "openai",
    model: "gpt-4o-mini",
    url: "https://api.openai.com/v1",
    key: process.env.OPENAI_API_KEY,
    input: 0.15,
    output: 0.6,
    quality: 95,
  },
  {
    name: "groq",
    model: "openai/gpt-oss-20b",
    url: "https://api.groq.com/openai/v1",
    key: process.env.GROQ_API_KEY,
    input: 0.075,
    output: 0.3,
    quality: 80,
  },
  {
    name: "mistral",
    model: "mistral-small-latest",
    url: "https://api.mistral.ai/v1",
    key: process.env.MISTRAL_API_KEY,
    input: 0.1,
    output: 0.3,
    quality: 88,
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
    abModel: clean(String(x.ab_model ?? x.abModel ?? "")).slice(0, 120),
    abPercent: Math.floor(num(x.ab_percent ?? x.abPercent, 0, 100)),
    shadowModel: clean(String(x.shadow_model ?? x.shadowModel ?? "")).slice(
      0,
      120,
    ),
    shadowPercent: Math.floor(
      num(x.shadow_percent ?? x.shadowPercent, 0, 100),
    ),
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
  const fromBlock = (zero: number) => (c: string) =>
    String(c.charCodeAt(0) - zero);
  return s
    // Hindi and other Indic/Arabic digit blocks are normalized first so the
    // ASCII phone, Aadhaar and PAN patterns below also catch PII typed with
    // Devanagari, Bengali, Gujarati, Gurmukhi, Oriya, Tamil, Kannada or
    // Malayalam digits.
    .replace(/[\u0966-\u096f]/g, fromBlock(0x0966))
    .replace(/[\u09e6-\u09ef]/g, fromBlock(0x09e6))
    .replace(/[\u0a66-\u0a6f]/g, fromBlock(0x0a66))
    .replace(/[\u0ae6-\u0aef]/g, fromBlock(0x0ae6))
    .replace(/[\u0b66-\u0b6f]/g, fromBlock(0x0b66))
    .replace(/[\u0be6-\u0bef]/g, fromBlock(0x0be6))
    .replace(/[\u0ce6-\u0cef]/g, fromBlock(0x0ce6))
    .replace(/[\u0d66-\u0d6f]/g, fromBlock(0x0d66))
    .replace(/[\u0660-\u0669]/g, fromBlock(0x0660))
    .replace(/[\u06f0-\u06f9]/g, fromBlock(0x06f0))
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, "[EMAIL]")
    .replace(/\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/gi, "[GSTIN]")
    .replace(/\b[A-Z]{4}0[A-Z0-9]{6}\b/gi, "[IFSC]")
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/gi, "[PAN]")
    .replace(
      /(?<![\w._%+-])[A-Za-z0-9._-]{2,}@[A-Za-z][A-Za-z0-9]{1,}(?![\w.-])/g,
      "[UPI]",
    )
    .replace(/(?<!\d)\d{4}[ -]?\d{4}[ -]?\d{4}(?!\d)/g, "[AADHAAR]")
    .replace(
      /(?<!\d)(?:\+?\d{1,3}[ .-]?)?\(?\d{3,5}\)?[ .-]?\d{3,5}[ .-]?\d{2,4}(?!\d)/g,
      (m) => (m.replace(/\D/g, "").length >= 10 ? "[PHONE]" : m),
    )
    // Labelled names in English or Hindi/Devanagari. Numeric Hindi PII is
    // already handled by the patterns above after digit normalization.
    .replace(
      /((?<![\p{L}])(?:full\s+name|customer\s+name|name|पूरा\s+नाम|नाम)(?:\s*[:：\-]\s*|\s+(?:is|है)\s+))([\p{L}][\p{L}\p{M}'’.-]*(?:\s+[\p{L}][\p{L}\p{M}'’.-]*){0,3})/giu,
      "$1[NAME]",
    )
    .replace(
      /((?<![\p{L}])(?:address|पता)\s*[:：\-]\s*)([^\n\r]{3,120})/giu,
      "$1[ADDRESS]",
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
// Cache-safety entity signature. Two queries that differ in a number
// (₹500 vs ₹5000), an order id (1042 vs 1044), a date, or a modality word
// ("cancel" vs "don't cancel", "today" vs "yesterday") MUST never share a
// cache entry — otherwise the semantic cache would serve a wrong answer.
// We fold an order-independent signature of those entities into the cache
// key, so any difference forces a cache MISS (fail-closed). PII has already
// been scrubbed, so the surviving digits are exactly the answer-relevant
// amounts / ids / dates we must guard on.
const MODALITY_ALIASES: Record<string, string> = {
  dont: "don't",
  "doesnt": "doesn't",
  "isnt": "isn't",
  "didnt": "didn't",
  cant: "can't",
  todays: "today",
  "today's": "today",
  yesterdays: "yesterday",
  "yesterday's": "yesterday",
  tomorrows: "tomorrow",
  "tomorrow's": "tomorrow",
};
const MODALITY = [
  "not",
  "no",
  "never",
  "don't",
  "dont",
  "doesn't",
  "doesnt",
  "isn't",
  "isnt",
  "didn't",
  "didnt",
  "cannot",
  "can't",
  "cant",
  "cancel",
  "only",
  "refund",
  "today",
  "todays",
  "today's",
  "yesterday",
  "yesterdays",
  "yesterday's",
  "now",
  "latest",
  "current",
  "tomorrow",
  "tomorrows",
  "tomorrow's",
  "delivered",
  "cancelled",
  "before",
  "after",
  "between",
  "earlier",
  "later",
  "first",
  "last",
  "more",
  "less",
  "above",
  "below",
  "under",
  "over",
  "without",
  "except",
  "transit",
];
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function entitySig(s: string): string {
  const text = String(s ?? "")
    .toLowerCase()
    .replace(/[’‘]/g, "'");
  const nums = (text.match(/\d+/g) ?? [])
    .map(Number)
    .sort((a, b) => a - b);
  const mods = [
    ...new Set(
      MODALITY.filter((w) =>
        new RegExp(`\\b${escapeRegExp(w)}\\b`).test(text),
      ).map((w) => MODALITY_ALIASES[w] ?? w),
    ),
  ].sort();
  return "n:" + nums.join(",") + "|m:" + mods.join(",");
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
