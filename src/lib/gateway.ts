import { db } from "@/db";
import { teams, traces, prompts, shadows } from "@/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { after } from "next/server";
import Ajv from "ajv";
import {
  demo,
  digest,
  embedding,
  entitySig,
  providers,
  render,
  scrub,
  simulate,
  hooks,
} from "./core";
import {
  enqueueTrace,
  processTraceOutbox,
  startTraceProcessor,
} from "./trace-pipeline";
startTraceProcessor();
const cache = new Map<
  string,
  { until: number; group: string; terms: string; v: number[]; reply: any }
>();
async function vector(q: string) {
  if (process.env.OPENAI_API_KEY) {
    try {
      const r = await fetch("https://api.openai.com/v1/embeddings", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ input: q, model: "text-embedding-3-small" }),
        signal: AbortSignal.timeout(1800),
      });
      if (r.ok) return (await r.json()).data[0].embedding as number[];
    } catch {}
  }
  const v = Array(512).fill(0);
  for (const word of embedding(q))
    v[parseInt(digest(word).slice(0, 6), 16) % 512]++;
  const norm = Math.hypot(...v);
  return v.map((n) => n / norm);
}
// Rolling-window circuit breaker (one per provider, process-local).
// OPEN when 5 consecutive failures OR >=50% failures over the last >=10 calls
// in a 60s window. After the cooldown a single half-open PROBE is admitted;
// its success closes the breaker, its failure re-opens it with a doubled
// cooldown (capped). This is what lets the gateway keep serving during a
// provider outage — and what the chaos header exercises.
const WINDOW = 60000;
type Circuit = {
  window: { t: number; ok: boolean }[];
  consec: number;
  until: number;
  cooldown: number;
  probingUntil: number;
  ms: number;
};
const circuits = new Map<string, Circuit>();
function state(name: string): Circuit {
  let s = circuits.get(name);
  if (!s) {
    s = {
      window: [],
      consec: 0,
      until: 0,
      cooldown: 30000,
      probingUntil: 0,
      ms: name === "groq" ? 300 : 800,
    };
    circuits.set(name, s);
  }
  return s;
}
function recordOutcome(s: Circuit, ok: boolean) {
  const now = Date.now();
  s.window.push({ t: now, ok });
  s.window = s.window.filter((x) => now - x.t < WINDOW);
  if (ok) {
    s.consec = 0;
    s.probingUntil = 0;
    s.until = 0;
    s.cooldown = 30000;
    return;
  }
  s.consec++;
  s.probingUntil = 0;
  const total = s.window.length;
  const failed = s.window.filter((x) => !x.ok).length;
  if (s.consec >= 5 || (total >= 10 && failed / total >= 0.5)) {
    s.until = now + s.cooldown;
    s.cooldown = Math.min(s.cooldown * 2, 300000);
    s.consec = 0;
  }
}
// True => skip this provider and fall back to the next one.
function shouldSkip(s: Circuit, now: number): boolean {
  if (s.until > now) return true; // currently open
  if (s.until !== 0) {
    if (s.probingUntil > now) return true; // a probe lease is already in flight
    s.probingUntil = now + 30000; // cooled down -> admit one half-open probe
    return false;
  }
  return false; // never opened
}
function clearProbe(s: Circuit) {
  s.probingUntil = 0;
}
const bucket = (seed: string) =>
  Number.parseInt(digest(seed).slice(0, 8), 16) % 100;
function textOf(reply: any): string {
  const message = reply?.choices?.[0]?.message;
  if (typeof message?.content === "string") return message.content;
  if (message?.tool_calls?.length) return JSON.stringify(message.tool_calls);
  return reply?.choices?.[0]?.delta?.content || "";
}
async function recordShadow(input: {
  team: string;
  traceId: string;
  primary: (typeof providers)[number];
  candidate: (typeof providers)[number];
  messages: any[];
  primaryText: string;
  maxTokens: number;
}) {
  const started = Date.now();
  let status = 502;
  let tokens = 0;
  let cost = 0;
  let similarity = 0;
  let detail = "";
  try {
    const payload = {
      model: input.candidate.model,
      messages: input.messages,
      stream: false,
      max_completion_tokens: input.maxTokens,
    };
    let reply: any;
    if (demo) {
      await wait(35);
      reply = simulate({ ...payload, tools: undefined });
      status = 200;
    } else {
      const res = await fetch(input.candidate.url + "/chat/completions", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + input.candidate.key,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(25000),
      });
      status = res.status;
      if (!res.ok) throw Error("shadow provider failed");
      reply = await res.json();
      status = 200;
    }
    const usage = reply.usage;
    if (usage) {
      tokens = usage.total_tokens || 0;
      cost =
        ((input.candidate.input * (usage.prompt_tokens || 0) +
          input.candidate.output * (usage.completion_tokens || 0)) *
          85) /
        1e6;
    }
    const score = (text: string) =>
      new Set(
        text
          .toLowerCase()
          .match(/[\p{L}\d]+/gu)
          ?.map((word) =>
            word === "repayment" || word === "reimbursement"
              ? "refund"
              : word === "price" || word === "fee"
                ? "cost"
                : word,
          ) || [],
      );
    const a = score(input.primaryText);
    const b = score(textOf(reply));
    const common = [...a].filter((word) => b.has(word)).length;
    similarity = a.size || b.size ? common / Math.max(a.size, b.size) : 1;
  } catch {
    detail = "Shadow request failed";
  }
  await db
    .insert(shadows)
    .values({
      time: started,
      team: input.team,
      sourceTrace: input.traceId,
      primaryProvider: input.primary.name,
      primaryModel: input.primary.model,
      shadowProvider: input.candidate.name,
      shadowModel: input.candidate.model,
      status,
      latency: Date.now() - started,
      tokens,
      cost,
      similarity,
      detail,
    })
    .catch(() => undefined);
}
const wait = (n: number) => new Promise((r) => setTimeout(r, n));
export async function gateway(
  req: Request,
  internal?: { team: string; source: string },
) {
  const start = Date.now(),
    id = crypto.randomUUID();
  let providerTime = 0,
    provider = "none",
    model = "auto",
    route = "auto",
    team = "Unknown",
    tokens = 0,
    cost = 0,
    cacheHit = false,
    fallback = false,
    reserved = 0,
    held = 0,
    teamId = "",
    detail = "",
    status = 200;
  const headers = () => ({
    "X-Tomato-Trace": id,
    "X-Tomato-Provider": provider,
    "X-Tomato-Cache": cacheHit ? "HIT" : "MISS",
    "X-Tomato-Fallback": String(fallback),
    "X-Tomato-Cost-INR": String(cost),
    ...(demo
      ? {
          "Server-Timing": `gateway;dur=${Date.now() - start - providerTime}, simulator;dur=${providerTime}`,
        }
      : {}),
    "X-Tomato-Mode": demo ? "simulation" : "live",
  });
  async function settle() {
    if (held) {
      await db
        .update(teams)
        .set({
          tokens: sql`${teams.tokens}+${tokens - held}`,
          spent: sql`greatest(0,${teams.spent}+${cost - reserved})`,
        })
        .where(eq(teams.id, teamId));
      held = 0;
    }
    const event = {
      time: start,
      id,
      provider,
      model,
      team,
      tokens,
      cost,
      route,
      latency: Date.now() - start,
      cache: cacheHit,
      fallback,
      status,
      source: internal?.source || "API",
      detail,
    };
    if (!teamId) {
      await enqueueTrace(event);
      after(() => processTraceOutbox().catch(() => undefined));
      return;
    }
    await enqueueTrace(event);
    after(() => processTraceOutbox().catch(() => undefined));
  }
  async function error(code: number, message: string) {
    status = code;
    detail = message;
    await settle();
    return Response.json(
      {
        error: {
          message,
          type: code === 429 ? "rate_limit_error" : "gateway_error",
          code,
        },
      },
      { status: code, headers: headers() },
    );
  }
  try {
    const auth = req.headers.get("authorization") || "";
    if (!internal && !/^Bearer .+/i.test(auth))
      return error(401, "Bearer key required");
    const identity = internal
      ? eq(teams.id, internal.team)
      : eq(teams.key, digest(auth.slice(7)));
    // PostgreSQL rechecks the predicate after a concurrent row update.
    const recent = sql`jsonb_path_query_array(${teams.requests}, '$[*] ? (@ > $cutoff)',jsonb_build_object('cutoff', ${Date.now() - 60000}::bigint))`;
    const [t] = await db
      .update(teams)
      .set({
        requests: sql`${recent} || jsonb_build_array(${Date.now()}::bigint)`,
      })
      .where(and(identity, sql`jsonb_array_length(${recent}) < ${teams.rpm}`))
      .returning();
    if (!t) {
      const [existing] = await db
        .select({ name: teams.name })
        .from(teams)
        .where(identity);
      if (!existing) return error(401, "Invalid API key");
      team = existing.name;
      return error(429, "Requests per minute exceeded");
    }
    team = t.name;
    teamId = t.id;
    let b = await req.json().catch(() => null);
    if (!b) return error(400, "Invalid JSON");
    if (b.prompt) {
      const [p] = await db
        .select()
        .from(prompts)
        .where(and(eq(prompts.name, b.prompt), eq(prompts.live, true)));
      if (!p) return error(404, "Live prompt not found");
      b.messages = [{ role: "user", content: render(p.body, b.variables) }];
      detail = p.name + " v" + p.version;
      delete b.prompt;
      delete b.variables;
    }
    if (!Array.isArray(b.messages) || !b.messages.length || b.n > 1)
      return error(400, "Expected messages and a single completion");
    const raw = JSON.stringify(b);
    if (raw.length > 128000) return error(413, "Request too large");
    b = scrub(b);
    if (
      t.blocked.some((word) =>
        JSON.stringify(b.messages)
          .toLowerCase()
          .includes(word.trim().toLowerCase()),
      )
    )
      return error(403, "Blocked by topic policy");
    const stream = !!b.stream,
      schema = b.response_format?.json_schema?.schema;
    let validate;
    if (schema) {
      try {
        validate = new Ajv({ strict: false, validateFormats: false }).compile(
          schema,
        );
      } catch {
        return error(400, "Invalid JSON schema");
      }
    }
    const chaos = hooks
      ? req.headers.get("x-tomato-chaos")?.split("fail-provider=")[1]
      : null;
    const choices = [...providers];
    const pinned = choices.find((p) => p.model === b.model);
    const abCandidate =
      !pinned && t.abModel
        ? choices.find((p) => p.model === t.abModel)
        : undefined;
    const ab =
      abCandidate &&
      t.abPercent > 0 &&
      bucket(teamId + ":" + id) < t.abPercent
        ? abCandidate
        : undefined;
    route = pinned
      ? "explicit"
      : ab
        ? `${t.policy}·ab:${ab.name}`
        : t.policy;
    choices.sort((a, c) => {
      const rank = (p: (typeof choices)[number]) =>
        pinned ? (p === pinned ? 0 : 1) : ab ? (p === ab ? 0 : 1) : 0;
      const byRank = rank(a) - rank(c);
      if (byRank) return byRank;
      return t.policy === "fastest"
        ? state(a.name).ms - state(c.name).ms
        : t.policy === "quality"
          ? (c.quality ?? 0) - (a.quality ?? 0)
          : a.input - c.input;
    });
    if (!choices.length) return error(503, "No providers configured");
    model = choices[0].model;
    const q = b.messages[0]?.content;
    const eligible =
      !chaos &&
      !internal &&
      !stream &&
      !schema &&
      !b.tools &&
      b.messages.length === 1 &&
      typeof q === "string" &&
      q.length < 1000 &&
      raw === JSON.stringify(b) &&
      t.ttl > 0;
    const group = digest(
      JSON.stringify([
        teamId,
        model,
        { ...b, messages: undefined },
        b.messages[0]?.role,
        entitySig(typeof q === "string" ? q : ""),
      ]),
    );
    const hash = digest(group + q);
    let v: number[] = [];
    if (eligible) {
      const exact = cache.get(hash);
      if (!exact || exact.until < start) v = await vector(q);
      for (const [k, c] of cache) {
        if (c.until < start) {
          cache.delete(k);
          continue;
        }
        if (c.group !== group) continue;
        if (
          k === hash ||
          (c.v.length === v.length &&
            embedding(q).length > 1 &&
            c.terms === embedding(q).join(" ") &&
            c.v.reduce((n, x, i) => n + x * v[i], 0) >=
              Math.max(0.9, t.threshold))
        ) {
          cacheHit = true;
          provider = choices[0].name;
          await settle();
          return Response.json(
            {
              ...c.reply,
              id: "chatcmpl-" + id,
              usage: {
                prompt_tokens: 0,
                completion_tokens: 0,
                total_tokens: 0,
              },
            },
            { headers: headers() },
          );
        }
      }
    }
    const max = Number(b.max_completion_tokens ?? b.max_tokens ?? 512);
    if (!Number.isInteger(max) || max <= 0 || max > 32768)
      return error(400, "Invalid max_tokens");
    const estimate = Buffer.byteLength(JSON.stringify(b)) + 100 + max;
    const hold = estimate * (schema ? 3 : 1);
    reserved = (hold * Math.max(...choices.map((p) => p.output)) * 85) / 1e6;
    const ok = await db
      .update(teams)
      .set({
        tokens: sql`${teams.tokens}+${hold}`,
        spent: sql`${teams.spent}+${reserved}`,
      })
      .where(
        and(
          eq(teams.id, t.id),
          sql`${teams.spent}+${reserved}<=${teams.budget}`,
          sql`${teams.tokens}+${hold}<=${teams.limit}`,
        ),
      )
      .returning({ id: teams.id });
    if (!ok.length)
      return error(
        429,
        "Token or INR budget insufficient for requested completion",
      );
    held = hold;
    for (const [i, p] of choices.entries()) {
      provider = p.name;
      model = p.model;
      fallback = i > 0;
      const s = state(provider);
      if (shouldSkip(s, Date.now()) && !chaos) continue;
      const account = (u: any) => {
        if (u) {
          tokens += u.total_tokens;
          cost +=
            ((p.input * u.prompt_tokens + p.output * u.completion_tokens) *
              85) /
            1e6;
        }
      };
      const payload = {
        ...b,
        model,
        stream: stream && !schema,
        max_completion_tokens: max,
      };
      delete payload.max_tokens;
      delete payload.stream_options;
      if (payload.stream) payload.stream_options = { include_usage: true };
      for (let attempt = 0; attempt < 2; attempt++) {
        const then = Date.now();
        try {
          if (chaos === provider) throw Error();
          let reply: any;
          for (let repair = 0; repair < 2; repair++) {
            if (demo) {
              const waiting = Date.now();
              await wait(35);
              providerTime += Date.now() - waiting;
              reply = simulate(payload);
            } else {
              const res = await fetch(p.url + "/chat/completions", {
                method: "POST",
                headers: {
                  Authorization: "Bearer " + p.key,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify(payload),
                signal: AbortSignal.timeout(25000),
              });
              if (!res.ok) {
                if (res.status === 400 || res.status === 422)
                  return error(400, "Provider rejected request parameters");
                throw Error();
              }
              if (payload.stream && res.body) {
                const [client, meter] = res.body.tee();
                recordOutcome(s, true);
                s.ms = Date.now() - then;
                after(async () => {
                  let pending = "";
                  try {
                    const reader = meter
                      .pipeThrough(new TextDecoderStream())
                      .getReader();
                    while (true) {
                      const { done, value } = await reader.read();
                      if (done) break;
                      const lines = (pending + value).split("\n");
                      pending = lines.pop()!;
                      for (const l of lines)
                        if (l.startsWith("data: {")) {
                          const chunk = JSON.parse(l.slice(6));
                          account(chunk.usage || chunk.x_groq?.usage);
                        }
                    }
                  } catch {
                    status = 502;
                  } finally {
                    await settle();
                  }
                });
                return new Response(client, {
                  headers: {
                    ...headers(),
                    "Content-Type": "text/event-stream",
                    "Cache-Control": "no-cache",
                    "X-Accel-Buffering": "no",
                  },
                });
              }
              reply = await res.json();
            }
            account(reply.usage);
            if (!validate) break;
            const content = reply.choices[0].message.content;
            try {
              if (validate(JSON.parse(content))) break;
            } catch {}
            if (repair)
              return error(502, "Output failed JSON schema after repair");
            payload.messages = [
              ...b.messages,
              { role: "assistant", content: scrub(content) || "" },
              {
                role: "user",
                content:
                  "Repair this JSON to match the supplied schema exactly.",
              },
            ];
            detail += " · repaired";
          }
          recordOutcome(s, true);
          s.ms = Date.now() - then;
          if (eligible && !fallback) {
            if (cache.size >= 1000) cache.delete(cache.keys().next().value!);
            cache.set(hash, {
              terms: embedding(q).join(" "),
              group,
              until: Date.now() + t.ttl * 1000,
              v,
              reply,
            });
          }
          if (
            !internal &&
            !chaos &&
            !stream &&
            !schema &&
            !b.tools &&
            t.shadowPercent > 0 &&
            t.shadowModel
          ) {
            const candidate = choices.find(
              (candidate) => candidate.model === t.shadowModel,
            );
            if (
              candidate &&
              candidate.model !== model &&
              bucket(id + ":" + teamId + ":shadow") < t.shadowPercent
            ) {
              after(() =>
                recordShadow({
                  team,
                  traceId: id,
                  primary: p,
                  candidate,
                  messages: b.messages,
                  primaryText: textOf(reply),
                  maxTokens: max,
                }),
              );
            }
          }
          await settle();
          if (stream) {
            const { choices, usage, ...base } = reply;
            const { message, finish_reason } = choices[0];
            const events = [
              {
                ...message,
                tool_calls: message.tool_calls?.map(
                  (x: any, index: number) => ({ ...x, index }),
                ),
              },
              {},
            ].map((delta, index) => ({
              ...base,
              object: "chat.completion.chunk",
              choices: [
                {
                  index: 0,
                  delta,
                  finish_reason: index ? finish_reason : null,
                },
              ],
            }));
            if (b.stream_options?.include_usage)
              events.push({
                ...base,
                object: "chat.completion.chunk",
                choices: [],
                usage,
              });
            return new Response(
              events
                .map((e) => "data: " + JSON.stringify(e) + "\n\n")
                .join("") + "data: [DONE]\n\n",
              {
                headers: { ...headers(), "Content-Type": "text/event-stream" },
              },
            );
          }
          return Response.json(reply, { headers: headers() });
        } catch {
          recordOutcome(s, false);
          if (s.until > Date.now()) break; // breaker opened: stop retrying, fall back
          if (!attempt) await wait(80 + Math.random() * 40);
        }
      }
    }
    return error(503, "All routes unavailable");
  } catch {
    return error(500, "Unable to complete gateway request");
  }
}
