import assert from "node:assert/strict";
const url = process.env.BASE_URL || "http://127.0.0.1:3000";
const post = (path, body, extra = {}) =>
  fetch(url + path, {
    method: "POST",
    headers: { "content-type": "application/json", ...extra },
    body: JSON.stringify(body),
  });
async function issue(params = {}) {
  const r = await post("/api/eval/team", {
    name: "Integration check",
    ...params,
  });
  assert.equal(r.status, 200);
  return (await r.json()).api_key;
}
function chat(
  key,
  q = "What is the capital of France?",
  params = {},
  extra = {},
) {
  return post(
    "/v1/chat/completions",
    { model: "auto", messages: [{ role: "user", content: q }], ...params },
    { Authorization: `Bearer ${key}`, ...extra },
  );
}
const a = await issue({ blocked_topics: ["gambling"] }),
  b = await issue({ rpm: 1 });
assert.equal((await chat(a, "gambling")).status, 403);
assert.equal((await chat(a)).headers.get("x-tomato-cache"), "MISS");
assert.equal(
  (await chat(a, "Please tell me the capital of France")).headers.get(
    "x-tomato-cache",
  ),
  "HIT",
);
assert.equal((await chat(b)).headers.get("x-tomato-cache"), "MISS");
assert.equal((await chat(b)).status, 429);
assert.equal((await chat(await issue({ budget_inr: 0 }))).status, 429);
const chaos = await chat(
  a,
  undefined,
  {},
  { "X-Tomato-Chaos": "fail-provider=groq" },
);
assert.equal(chaos.headers.get("x-tomato-provider"), "openai");
assert.equal(chaos.status, 200);
console.log("PASS: policy, semantic cache, isolation, RPM, budget, fallback");
const consolePost = (body) =>
  post("/api/console", body, {
    Authorization: "Bearer " + (process.env.TOMATO_ADMIN_KEY || ""),
  });
const agent = await (
  await consolePost({
    action: "agent",
    team: "team0",
    input: "Please refund my order #1042.",
  })
).json();
console.log(agent);
assert.equal(agent.steps.at(-1).order.state, "Refunded");
await consolePost({ action: "reset" });
await consolePost({
  action: "eval",
  name: "refund-eligibility",
  team: "team0",
  data: "Delivered | YES\nCancelled | YES\nIn transit | NO",
});
if (chaos.headers.get("x-tomato-mode") === "simulation") {
  const schema = {
    name: "reply",
    schema: {
      type: "object",
      properties: { answer: { type: "string" } },
      required: ["answer"],
    },
  };
  const validated = await (
    await chat(a, "Reply in JSON", {
      response_format: { type: "json_schema", json_schema: schema },
    })
  ).json();
  assert.equal(
    typeof JSON.parse(validated.choices[0].message.content).answer,
    "string",
  );
  const tool = await chat(a, "Look up order #1042", {
    stream: true,
    tools: [
      {
        type: "function",
        function: {
          name: "lookup_order",
          parameters: {
            type: "object",
            properties: { order_id: { type: "string" } },
          },
        },
      },
    ],
  });
  assert.match(await tool.text(), /lookup_order/);
  const overhead = [];
  const times = await Promise.all(
    Array.from({ length: 50 }, async () => {
      const t = performance.now();
      const r = await chat(a, "hello", { stream: true });
      const text = await r.text();
      assert.equal(r.status, 200);
      assert(text.includes("[DONE]"));
      overhead.push(
        Number(r.headers.get("server-timing").match(/gateway;dur=(\d+)/)[1]),
      );
      return performance.now() - t;
    }),
  );
  overhead.sort((a, b) => a - b);
  console.log("Server gateway ms p50/p95", overhead[24], overhead[47]);
  times.sort((a, b) => a - b);
  console.log("Simulated local streams ms p50/p95", times[24], times[47]);
}
