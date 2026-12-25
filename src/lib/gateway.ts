import { db } from "@/db";
import { teams, traces, prompts } from "@/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { after } from "next/server";
import Ajv from "ajv";
import {
  demo,
  digest,
  embedding,
  providers,
  render,
  scrub,
  simulate,
  hooks,
} from "./core";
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
const circuits = new Map<string, { fail: number; until: number; ms: number }>();
const queue: (typeof traces.$inferInsert)[] = [];
async function flush() {
  const batch = queue.splice(0, 200);
  if (batch.length)
    try {
      await db.insert(traces).values(batch);
    } catch {
      if (queue.length < 5000) queue.unshift(...batch);
    }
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
    queue.push({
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
    });
    after(flush);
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
    route = pinned ? "explicit" : t.policy;
    const state = (name: string) => {
      if (!circuits.has(name))
        circuits.set(name, {
          fail: 0,
          until: 0,
          ms: name === "groq" ? 300 : 800,
        });
      return circuits.get(name)!;
    };
    choices.sort((a, c) =>
      pinned
        ? a === pinned
          ? -1
          : 1
        : t.policy === "fastest"
          ? state(a.name).ms - state(c.name).ms
          : t.policy === "quality"
            ? c.input - a.input
            : a.input - c.input,
    );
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
      t.ttl > 0 &&
      !/today|now|latest|current|\d|\b(not|never|no)\b/i.test(q);
    const group = digest(
      JSON.stringify([
        teamId,
        model,
        { ...b, messages: undefined },
        b.messages[0]?.role,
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
      if (s.until > Date.now() && !chaos) continue;
      if (s.until) s.until = Date.now() + 30000;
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
                s.fail = s.until = 0;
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
          s.fail = s.until = 0;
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
          if (++s.fail >= 3) {
            s.until = Date.now() + 30000;
            break;
          }
          if (!attempt) await wait(80 + Math.random() * 40);
        }
      }
    }
    return error(503, "All routes unavailable");
  } catch {
    return error(500, "Unable to complete gateway request");
  }
}
