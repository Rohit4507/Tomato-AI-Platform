# Tomato AI

Next.js App Router, TypeScript, PostgreSQL and Drizzle. The preview is a **sandbox**. Without provider keys it uses a deterministic simulator, not a live LLM. The overview defaults to illustrative sample data in this mode. Switch **Sample data → Recorded data** in the header for the current database (up to 5,000 recent traces); the five sample providers are not five installed integrations. The two implemented adapters are OpenAI and Groq. Provider icons: LobeHub Icons.

## Run

1. Install Node 22 and PostgreSQL, create an empty database, run `npm ci`, copy `.env.example` to `.env`, and set `DATABASE_URL`.
2. `npx drizzle-kit push` creates the tables. Run `npm run dev` or `npm run build` followed by `npm start`. Health: `/api/health`. Open the console to seed initial teams, two prompt versions, and three mock orders. Rotate a seed team's key or create your own. The raw key is only returned once.
3. For live use set `OPENAI_API_KEY`, `GROQ_API_KEY`, a random `TOMATO_ADMIN_KEY`, and `TOMATO_DEMO=false`. **Both** provider credentials are required for fallback and two-model comparisons. Setting either key disables simulation. The live console is locked without the admin key; enter it in the session sign-in dialog. Use HTTPS behind your identity proxy. Demo without an admin key is open; do not expose it to untrusted users. Disable `TOMATO_EVAL` outside isolated evaluation environments. Restart after env changes.

## API and walkthrough

`TOMATO_EVAL=true` enables `POST /api/eval/team` with optional `rpm`, `budget_inr`, `token_budget`, `blocked_topics`, `GET /api/eval/providers`, and the chaos header. The team endpoint issues a spend-capable key **without authentication**. Use only for tests.

```sh
curl -X POST localhost:3000/api/eval/team -H 'Content-Type: application/json' -d '{"rpm":60,"budget_inr":100,"blocked_topics":["gambling"]}'
# Export the returned api_key as KEY
curl -N localhost:3000/v1/chat/completions -H "Authorization: Bearer $KEY" \
 -H 'Content-Type: application/json' -H 'X-Tomato-Chaos: fail-provider=groq' \
 -d '{"model":"auto","messages":[{"role":"user","content":"Hello"}],"stream":true,"stream_options":{"include_usage":true}}'
```

Single-choice text chat accepts OpenAI function `tools`, tool messages and `response_format.json_schema`. Read `X-Tomato-Trace`, `X-Tomato-Cache`, `X-Tomato-Provider`, `X-Tomato-Fallback` and `X-Tomato-Mode`. For a live registry prompt replace `messages` with `"prompt":"refund-eligibility","variables":{"input":"Delivered"}`. Promote in Prompts; the next call reads the current version. Evaluations snapshots the latest two versions and a dataset of `input | expected` lines. Accuracy is trimmed case-insensitive exact match. Fallback to a different model counts as an error, not a successful comparison.

In Refund agent run order 1042. The application asks the gateway for tool calls, reads the order, conditionally changes Delivered/Cancelled to Refunded, then asks for a summary. Order IDs must match and refund state changes require a previous lookup and an eligible state. Repeated calls cannot charge twice. Try 1044 for an in-transit order. Search Traces for `Refund agent` and open a row. No raw messages are stored. Only mock orders are modified.

`/mcp` implements stateless JSON HTTP MCP (2025-06-18). Send a bearer `TOMATO_MCP_KEY` (defaults to admin key). Initialize, list tools, then call `team_spend` with `day` equal to `today`, `yesterday` (default) or `YYYY-MM-DD`. Results rank teams by recorded INR for an India calendar day. Only recorded trace metadata is queried, not dashboard fixtures.

## Service layout

The preview co-hosts services in one Next.js process. The public route and internal console calls use the same gateway implementation; no console/agent/eval code issues provider requests directly. To isolate the data plane, deploy another instance on a private origin with the same DB and provider config. Set the same high-entropy `TOMATO_SERVICE_TOKEN` on both and `TOMATO_GATEWAY_URL` only on the control plane/worker. Restrict the gateway ingress to `/v1` and health, and control ingress to console paths. With `TOMATO_EXTERNAL_WORKER=true` on the control plane, run `npx tsx src/worker.ts` with the DB, gateway URL, token and matching provider configuration. Jobs are persisted and atomically claimed; a stopped worker leaves queued jobs for restart. Interrupted running jobs require manual requeue. By default Next `after` runs jobs after submission.

- **Hot path:** auth by SHA-256 key digest, atomic PostgreSQL rolling-minute admission, prompt expansion, recursive PII masking and topic checks, routing/cache, conditional token/INR reservation, upstream generation and usage settlement. One active key per team. Budget ceilings are cumulative, not calendar resets. Conservative byte-based reservations can reject a request that would have fit the actual usage. Costs use illustrative per-million rates in `src/lib/core.ts` and ₹85/USD. Chat usage is from upstream, including schema repairs; simulator counts are estimates. Embedding charges are not included. A process failure can leave reservations to reconcile.
- **Streaming and traces:** normal live SSE passes through and a tee reads final usage after the response. Schema-constrained output is buffered for Ajv validation and one repair retry before release. Post-commit stream failure cannot safely switch models and can omit final usage. A process-local queue batches metadata writes to PostgreSQL via `after`, not awaited on the request path. It is not durable across crashes. No request bodies or provider error bodies are logged by the app.
- **Routing:** known models pin the first attempt; unknown names follow the team policy. Cheapest ranks configured rates, fastest uses recent observed timing, quality prioritizes GPT-4o mini. Transient failures retry once with jitter, then fall back. Three failed attempts open a process-local breaker for 30 seconds; the next ordinary caller takes a half-open probe. Success resets it. Chaos requests bypass cache and force the named provider to fail. Midstream retries are intentionally excluded.
- **Cache:** one short non-streaming message only; no tools, redacted input, numeric or common time-sensitive/negated questions. Entries include team, selected model, role and settings. Exact hits skip vectorization. Semantic hits require matching ordered normalized terms AND cosine similarity above a configurable floor (minimum 0.9). Uses OpenAI text-embedding-3-small when configured, otherwise a local synonym-normalized hashed feature vector. Bounded at 1,000 entries per process with per-team TTL; set TTL zero for sensitive workloads. These checks reduce false hits, not a correctness guarantee. Pattern-based PII/topic rules are not a comprehensive DLP classifier.
- **At 10×:** hot team rows, database connections, JSON rolling windows and per-process queue/cache/breaker state are likely bottlenecks. Move rate admission to shared atomic counters, use a durable broker with independent consumers, shared cache and breakers, and indexed/time-partitioned traces with database aggregates before a broad rollout. Add SSO/RBAC, audit logs, secret rotation, dynamic pricing and reservation reconciliation.

## Checks and measured results

Run `node tests/redact.cjs` and `node tests/check.mjs` against a fresh isolated demo with hooks enabled (`BASE_URL` defaults to `http://127.0.0.1:3000`). Integration tests create teams, consume test budgets, perform/reset mock order 1042 and enqueue a comparison. Use only on a disposable instance. The stream benchmark runs only in simulation. Also run `npx next typegen`, `npm exec tsc -- --noEmit`, and `npm run build`.

Production build in the sandbox, one local burst, 50 concurrent SSE completions on a single team: **p50/p95 120/175 ms gateway-only** (handler start through response construction minus observed simulator wait, using `Server-Timing`); **294/306 ms end to end** through `[DONE]`. All 50 completed. The sub-50 ms p95 goal was **not met**. This is not a live provider benchmark. The simulator exercised lookup and refund on order 1042 (₹649) and completed four version/model combinations. Synthetic accuracy is not evidence of real model quality.
