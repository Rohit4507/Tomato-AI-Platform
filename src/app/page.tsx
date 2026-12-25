"use client";
import { useState, useEffect, useCallback } from "react";
import {
  LayoutDashboard,
  Layers,
  Route,
  Users,
  Wallet,
  ShieldCheck,
  FileText,
  FlaskConical,
  Bot,
  BookOpen,
  Settings,
  PanelLeft,
  ChevronRight,
  Bell,
  CalendarDays,
  Play,
  Plus,
  X,
  Copy,
  RefreshCw,
  AudioLines,
  ChevronDown,
  Blocks,
  ChevronsUpDown,
  Check,
  ArrowUpRight,
  Terminal,
} from "lucide-react";
import Overview, { Brand, Dropdown, periods } from "./overview";
const groups: any[] = [
  [
    "Platform",
    ["Overview", LayoutDashboard],
    ["Traces", AudioLines],
    ["Providers", Layers],
    ["Routing", Route],
  ],
  [
    "Management",
    ["Teams & keys", Users],
    ["Budgets", Wallet],
    ["Guardrails", ShieldCheck],
  ],
  [
    "Develop",
    ["Prompts", FileText],
    ["Evaluations", FlaskConical],
    ["Refund agent", Bot],
  ],
  ["Resources", ["API docs", BookOpen], ["Settings", Settings]],
];
function Logo() {
  return (
    <div className="logo">
      <svg viewBox="0 0 44 44" width="36" height="36">
        <path
          d="M5 15C11 7 29 6 37 13C47 22 38 40 22 40C6 40-2 25 5 15"
          fill="#f53f36"
        />
        <path
          d="M6 26Q6 19 11 17"
          stroke="white"
          strokeWidth="2.7"
          fill="none"
          strokeLinecap="round"
        />
        <path
          d="M21 10Q17 6 10 7L16 11Q12 12 10 16L20 14Q19 17 21 20L25 14L34 16L29 11L35 7Q28 6 24 9L26 3Q22 0 21 10"
          fill="#159058"
        />
      </svg>
      Tomato AI
    </div>
  );
}
const defaults = {
  name: "",
  rpm: 120,
  budget: 5000,
  limit: 10000000,
  policy: "cheapest",
  blocked: [],
  threshold: 0.94,
  ttl: 900,
  abModel: "",
  abPercent: 0,
  shadowModel: "",
  shadowPercent: 0,
};
function Fields({ form, set, providers = [] }: any) {
  return (
    <div className="fields">
      {Object.entries({
        name: "Team name",
        rpm: "Requests / minute",
        budget: "Budget (₹)",
        limit: "Token budget",
        ttl: "Cache TTL (seconds)",
        threshold: "Similarity threshold (0.9–1)",
      }).map(([k, label]) => (
        <label key={k}>
          {label}
          <input
            required
            type={k === "name" ? "text" : "number"}
            step={["budget", "threshold"].includes(k) ? "any" : 1}
            min={k === "threshold" ? 0.9 : 0}
            max={k === "threshold" ? 1 : undefined}
            value={form[k]}
            onChange={(e) => set({ ...form, [k]: e.target.value })}
          />
        </label>
      ))}
      <label>
        Routing policy
        <select
          value={form.policy}
          onChange={(e) => set({ ...form, policy: e.target.value })}
        >
          <option value="cheapest">Cheapest</option>
          <option value="fastest">Fastest</option>
          <option value="quality">Best quality</option>
        </select>
      </label>
      <label>
        Blocked topics
        <input
          placeholder="Comma separated"
          value={form.blocked.join(",")}
          onChange={(e) => set({ ...form, blocked: e.target.value.split(",") })}
        />
      </label>
      <label>
        A/B candidate model
        <select
          value={form.abModel || ""}
          onChange={(e) => set({ ...form, abModel: e.target.value })}
        >
          <option value="">Disabled</option>
          {providers.map((p: any) => (
            <option key={p.name} value={p.model}>
              {p.model}
            </option>
          ))}
        </select>
      </label>
      <label>
        A/B traffic %
        <input
          type="number"
          min="0"
          max="100"
          value={form.abPercent || 0}
          onChange={(e) => set({ ...form, abPercent: e.target.value })}
        />
      </label>
      <label>
        Shadow candidate model
        <select
          value={form.shadowModel || ""}
          onChange={(e) => set({ ...form, shadowModel: e.target.value })}
        >
          <option value="">Disabled</option>
          {providers.map((p: any) => (
            <option key={p.name} value={p.model}>
              {p.model}
            </option>
          ))}
        </select>
      </label>
      <label>
        Shadow traffic %
        <input
          type="number"
          min="0"
          max="100"
          value={form.shadowPercent || 0}
          onChange={(e) => set({ ...form, shadowPercent: e.target.value })}
        />
      </label>
    </div>
  );
}
export default function Home() {
  const [d, data] = useState<any>({
      teams: [],
      events: [],
      versions: [],
      runs: [],
      items: [],
      providers: [],
    }),
    [page, nav] = useState("Overview"),
    [fold, toggle] = useState(false),
    [modal, show] = useState(""),
    [form, set] = useState<any>({}),
    [range, period] = useState(periods[0]),
    [mode, switchMode] = useState(""),
    [team, select] = useState("team0"),
    [busy, loading] = useState(false),
    [err, error] = useState(""),
    [answer, reply] = useState<any>(),
    [input, write] = useState("What is the refund policy?"),
    [model, choose] = useState("auto"),
    [dataset, edit] = useState(
      "Delivered | YES\nCancelled | YES\nIn transit | NO",
    ),
    [prompt, pick] = useState("refund-eligibility"),
    [copied, copy] = useState(false);
  const headers = () => ({
    "Content-Type": "application/json",
    Authorization: "Bearer " + (sessionStorage.admin || ""),
  });
  const refresh = useCallback(async () => {
    try {
      const r = await fetch("/api/console", { headers: headers() });
      if (r.status === 401) {
        show("Admin access");
        return;
      }
      if (!r.ok) throw Error();
      data(await r.json());
    } catch {
      error("Gateway connection unavailable");
    }
  }, []);
  useEffect(() => {
    const initial = setTimeout(() => {
      void refresh();
    }, 0);
    const timer = setInterval(refresh, 7000);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
    };
  }, [refresh]);
  const sample = mode
    ? mode === "Sample data"
    : d.demo !== false && (page === "Overview" || !d.events.length);
  const group = groups.find((g) =>
    g.slice(1).some(([n]: any) => n === page),
  )[0];
  const home = ["Overview", "Traces"].includes(page);
  function popup(s: string, f: any = {}) {
    show(s);
    set(f);
    error("");
    reply(null);
    copy(false);
  }
  function go(p: string) {
    nav(p);
    popup("");
    if (innerWidth <= 900) toggle(false);
    write(
      p === "Refund agent"
        ? "Please refund my order #1042."
        : "What is the refund policy?",
    );
    if (p === "Playground") popup(p);
  }
  async function post(action: string, x: any = {}) {
    loading(true);
    error("");
    try {
      const r = await fetch("/api/console", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ team, action, ...x }),
      });
      const j = await r.json();
      if (j.error) throw Error(j.error.message || j.error);
      if (j.api_key) popup("New API key", j);
      else if (action === "play" || action === "agent") {
        reply(j);
        switchMode("Recorded data");
      } else popup("");
      await refresh();
      setTimeout(refresh, 700);
    } catch (e: any) {
      error(e.message);
    } finally {
      loading(false);
    }
  }
  const selector = (
    <label>
      Team
      <select value={team} onChange={(e) => select(e.target.value)}>
        {d.teams.map((t: any) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
    </label>
  );
  function chat(agent: boolean) {
    return (
      <div className="stack">
        {selector}
        {!agent && (
          <label>
            Model
            <select value={model} onChange={(e) => choose(e.target.value)}>
              <option value="auto">Auto · team policy</option>
              {d.providers.map((p: any) => (
                <option key={p.name}>{p.model}</option>
              ))}
            </select>
          </label>
        )}
        <label>
          {agent ? "Customer request" : "Message"}
          <textarea value={input} onChange={(e) => write(e.target.value)} />
        </label>
        <button
          className="dark"
          disabled={busy || !input}
          onClick={() => post(agent ? "agent" : "play", { input, model })}
        >
          <Play />
          {busy ? "Running…" : agent ? "Run agent" : "Send request"}
        </button>
        {answer && (
          <div className="result">
            {answer.steps?.map((s: any, i: number) => (
              <p key={i}>
                <code>{s.name}</code> → {s.order?.state || "Not found"}
              </p>
            ))}
            {answer.answer || answer.choices?.[0]?.message.content}
            <p>
              {answer.model}{" "}
              {answer.usage && answer.usage.total_tokens + " tokens"}
            </p>
            <button onClick={() => go("Traces")}>
              See traces <ChevronRight />
            </button>
          </div>
        )}
      </div>
    );
  }
  const config = ["Teams & keys", "Routing", "Budgets", "Guardrails"].includes(
    page,
  );
  return (
    <div className={fold ? "app folded" : "app"}>
      {fold && <div className="veil" onClick={() => toggle(false)} />}
      <aside>
        <Logo />
        {groups.map(([label, ...links]) => (
          <div className="group" key={label}>
            <h5>{label}</h5>
            {links.map(([n, Icon]: any) => (
              <button
                className={page === n ? "active" : ""}
                key={n}
                onClick={() => go(n)}
              >
                <Icon />
                {n}
                {n === "API docs" && <ArrowUpRight className="end" />}
              </button>
            ))}
          </div>
        ))}
        <button className="user" onClick={() => popup("Workspace")}>
          <span className="avatar">AR</span>
          <span>
            Arjun Rao<small>Admin</small>
          </span>
          <ChevronsUpDown className="end" />
        </button>
      </aside>
      <div className="shell">
        <header>
          <button
            className="plain"
            aria-label="Toggle navigation"
            onClick={() => toggle(!fold)}
          >
            <PanelLeft />
          </button>
          <span className="divider" />
          <span className="crumb">{group}</span>
          <ChevronRight className="crumb" size={14} />
          <b>{page}</b>
          <button className="plain online" onClick={() => go("Providers")}>
            <i />
            {d.providers.length ? "Gateway online" : "Connecting"}
          </button>
          <span className="divider" />
          <button
            className="plain notice"
            aria-label="Notifications"
            onClick={() => popup("Notifications")}
          >
            <Bell />
          </button>
        </header>
        <main>
          <div className="headline row">
            <h1>{page}</h1>
            <div className="actions">
              {home && (
                <>
                  <Dropdown value={range} items={periods} change={period}>
                    <CalendarDays size={16} />
                  </Dropdown>
                  <button
                    className="dark"
                    onClick={() => {
                      write("What is the refund policy?");
                      popup("Playground");
                    }}
                  >
                    <Play size={15} />
                    Playground
                  </button>
                </>
              )}
              {config && (
                <button
                  className="dark"
                  onClick={() => popup("New team", defaults)}
                >
                  <Plus />
                  New team
                </button>
              )}
              {page === "Prompts" && (
                <button
                  className="dark"
                  onClick={() => popup("New prompt", { name: "", body: "" })}
                >
                  <Plus />
                  New prompt
                </button>
              )}
            </div>
          </div>
          {!modal && err && <p className="error">{err}</p>}
          {home && (
            <Overview
              {...{
                sample,
                events: d.events,
                page,
                go,
                range,
                open: (r: any) => popup("Trace details", r),
              }}
            />
          )}
          {config && (
            <div className="stack">
              {d.teams.map((t: any) => (
                <section className="box padded row team" key={t.id}>
                  <div>
                    <h3>{t.name}</h3>
                    <p>
                      {page === "Guardrails"
                        ? "PII redaction on · Blocked: " +
                          (t.blocked.join(", ") || "None")
                        : page === "Routing"
                          ? `${t.policy} · Cache ${t.ttl}s · Threshold ${t.threshold}${t.abPercent ? ` · A/B ${t.abPercent}% ${t.abModel}` : ""}${t.shadowPercent ? ` · Shadow ${t.shadowPercent}% ${t.shadowModel}` : ""}`
                          : `₹${t.spent.toFixed(4)} / ₹${t.budget} · ${t.tokens.toLocaleString()} / ${t.limit.toLocaleString()} tokens · ${t.rpm} RPM`}
                    </p>
                  </div>
                  <div className="actions">
                    {page === "Teams & keys" && (
                      <button onClick={() => popup("Rotate key", t)}>
                        Rotate key
                      </button>
                    )}
                    <button onClick={() => popup("Edit team", t)}>
                      Configure
                    </button>
                  </div>
                </section>
              ))}
            </div>
          )}
          {page === "Routing" && d.experiments?.length > 0 && (
            <section className="box padded stack">
              <h3>Online A/B metrics</h3>
              <p>Recorded gateway traces grouped by experiment route and model.</p>
              {d.experiments.map((row: any, i: number) => (
                <div className="item row" key={i}>
                  {row.route} · {row.model}
                  <b>
                    {row.count} requests · {row.errorRate.toFixed(1)}% errors ·{" "}
                    {row.avgLatency} ms · ₹{row.avgCost.toFixed(5)}
                  </b>
                </div>
              ))}
            </section>
          )}
          {page === "Providers" && (
            <>
              <section className="box padded">
                <h3>Gateway routes</h3>
                <p>
                  {d.demo
                    ? "Simulation mode · No external API keys configured."
                    : "Configured provider adapters"}
                </p>
                {d.providers.map((p: any) => (
                  <div className="row item" key={p.name}>
                    <Brand name={p.name} />
                    <code>{p.model}</code>
                    <span className="pill">
                      {d.demo ? "Simulated" : "Configured"}
                    </span>
                  </div>
                ))}
              </section>
              <button onClick={() => go("Routing")}>
                Manage routing <ChevronRight />
              </button>
            </>
          )}
          {page === "Prompts" &&
            d.versions.map((v: any) => (
              <section className="box padded" key={v.id}>
                <div className="row">
                  <h3>
                    {v.name} · v{v.version}
                  </h3>
                  {v.live ? (
                    <span className="pill">Live</span>
                  ) : (
                    <button onClick={() => post("promote", v)}>Promote</button>
                  )}
                </div>
                <p>{v.body}</p>
                <button onClick={() => popup("New version", v)}>
                  Create version
                </button>
              </section>
            ))}
          {page === "Evaluations" && (
            <>
              <section className="box padded stack">
                <h3>Compare latest two versions across providers</h3>
                {selector}
                <label>
                  Prompt
                  <select value={prompt} onChange={(e) => pick(e.target.value)}>
                    {Array.from(
                      new Set<string>(d.versions.map((v: any) => v.name)),
                    ).map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Dataset · input | expected output
                  <textarea
                    value={dataset}
                    onChange={(e) => edit(e.target.value)}
                  />
                </label>
                <button
                  className="dark"
                  disabled={busy}
                  onClick={() => post("eval", { name: prompt, data: dataset })}
                >
                  <Play />
                  Run evaluation
                </button>
              </section>
              {d.runs.map((run: any) => (
                <section className="box padded" key={run.id}>
                  <h3>
                    {run.name} · {run.status}
                  </h3>
                  <details>
                    <summary>Dataset</summary>
                    {run.data.map((pair: string[], i: number) => (
                      <p key={i}>{pair.join(" → ")}</p>
                    ))}
                  </details>
                  {run.results?.map((r: any, i: number) => (
                    <div key={i} className="item row">
                      v{r.version} · {r.model}
                      <b>
                        {r.accuracy}% accuracy · {r.latency} ms · ₹
                        {r.cost.toFixed(5)} · {r.errors} errors
                      </b>
                    </div>
                  ))}
                </section>
              ))}
            </>
          )}
          {page === "Refund agent" && (
            <div className="split">
              <section className="box padded">{chat(true)}</section>
              <section className="box padded">
                <h3>Mock orders</h3>
                {d.items.map((o: any) => (
                  <button
                    className="item row plain"
                    key={o.id}
                    onClick={() => write(`Please refund my order #${o.id}.`)}
                  >
                    #{o.id} · ₹{o.amount}
                    <b>{o.state}</b>
                  </button>
                ))}
                <button onClick={() => post("reset")}>
                  <RefreshCw />
                  Reset #1042
                </button>
              </section>
            </div>
          )}
          {page === "Settings" && (
            <section className="box padded stack">
              <h3>Workspace preferences</h3>
              <label>
                Dashboard source
                <select
                  value={sample ? "Sample data" : "Recorded data"}
                  onChange={(e) => switchMode(e.target.value)}
                >
                  <option>Recorded data</option>
                  <option>Sample data</option>
                </select>
              </label>
              <p>
                Provider mode: {d.demo ? "Simulation" : "Live"} · Currency: INR
                · Last 5,000 recorded traces
              </p>
              <button onClick={() => go("Teams & keys")}>
                Manage team settings
              </button>
            </section>
          )}
          {page === "API docs" && (
            <section className="box padded stack">
              <h3>Chat completions</h3>
              <p>
                Create a team or rotate a key in Teams & keys. Pass the key as a
                Bearer token. Use auto to follow the team routing policy.
              </p>
              <pre>{`curl ${typeof window !== "undefined" ? window.location.origin : ""}/v1/chat/completions \\\n  -H 'Authorization: Bearer YOUR_KEY' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"model":"auto","messages":[{"role":"user","content":"Hello"}]}'`}</pre>
              <p>
                Use stream: true for SSE. Function tools use the OpenAI tools
                format. For registered prompts replace messages with prompt and
                variables.
              </p>
              <button onClick={() => go("Teams & keys")}>Teams & keys</button>
            </section>
          )}
        </main>
      </div>
      {modal && (
        <div
          className="shade"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && modal !== "Admin access")
              popup("");
          }}
        >
          <section className="box dialog stack">
            <div className="row">
              <h2>{modal}</h2>
              {modal !== "Admin access" && (
                <button className="plain" onClick={() => popup("")}>
                  <X />
                </button>
              )}
            </div>
            {modal === "Playground" && chat(false)}
            {modal === "Admin access" && (
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  sessionStorage.admin = form.password;
                  popup("");
                  refresh();
                }}
              >
                <input
                  type="password"
                  placeholder="Admin key"
                  onChange={(e) => set({ password: e.target.value })}
                />
                <button>Sign in</button>
              </form>
            )}
            {["Edit team", "New team"].includes(modal) && (
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  post(form.id ? "update" : "create", {
                    ...form,
                    team: form.id,
                  });
                }}
              >
                <Fields {...{ form, set, providers: d.providers }} />
                <button className="dark" disabled={busy}>
                  Save team
                </button>
              </form>
            )}
            {modal === "Rotate key" && (
              <>
                <p>
                  This invalidates the current key for {form.name} immediately.
                </p>
                <button onClick={() => post("rotate", { team: form.id })}>
                  Confirm rotation
                </button>
              </>
            )}
            {modal === "New API key" && (
              <>
                <p>Copy this key now. Only its hash is stored.</p>
                <code>{form.api_key}</code>
                <button
                  onClick={() =>
                    navigator.clipboard
                      .writeText(form.api_key)
                      .then(() => copy(true))
                  }
                >
                  {copied ? <Check /> : <Copy />}
                  {copied ? "Copied" : "Copy key"}
                </button>
              </>
            )}
            {modal === "Trace details" &&
              Object.entries(form).map(([k, v]) => (
                <div className="row" key={k}>
                  {k}
                  <code>{String(v)}</code>
                </div>
              ))}
            {modal === "Notifications" && (
              <>
                <p>
                  {d.demo
                    ? "Provider simulation is active. Connect API credentials for live generation."
                    : "Gateway configured."}
                </p>
                <p>
                  {d.events.filter((r: any) => r.status >= 400).length} errors
                  in recent recorded traffic.
                </p>
                <button
                  onClick={() => {
                    switchMode("Recorded data");
                    go("Traces");
                  }}
                >
                  Review traces
                </button>
              </>
            )}
            {modal === "Workspace" && (
              <>
                <p>Arjun Rao · Platform administrator</p>
                <button onClick={() => go("Settings")}>
                  Workspace settings
                </button>
              </>
            )}
            {["New prompt", "New version"].includes(modal) && (
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  post("prompt", form);
                }}
              >
                <input
                  required
                  disabled={!!form.id}
                  placeholder="Prompt name"
                  value={form.name}
                  onChange={(e) => set({ ...form, name: e.target.value })}
                />
                <textarea
                  required
                  placeholder="Use {{input}} for variables"
                  value={form.body}
                  onChange={(e) => set({ ...form, body: e.target.value })}
                />
                <button className="dark">Save version</button>
              </form>
            )}
            {err && <p className="error">{err}</p>}
          </section>
        </div>
      )}
      {home && (
        <button
          className="source"
          onClick={() => switchMode(sample ? "Recorded data" : "Sample data")}
          title="Change data source"
        >
          <Blocks />
          {sample ? "Sample data" : "Recorded data"}
          <ChevronsUpDown />
        </button>
      )}
    </div>
  );
}
