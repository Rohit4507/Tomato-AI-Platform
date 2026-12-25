"use client";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  ArrowRight,
  IndianRupee,
  Database,
  Timer,
  ChevronDown,
  Search,
} from "lucide-react";
import { useEffect, useState } from "react";
const logos: Record<string, string> = {
  OpenAI: "openai",
  Anthropic: "claude-color",
  Google: "gemini-color",
  Meta: "meta-color",
  Mistral: "mistral-color",
  Groq: "groq",
};
const colors = ["#396bf5", "#9060f6", "#18b895", "#ffac42", "#ec6387"];
const names = Object.keys(logos);
const models = [
  "gpt-4o-mini",
  "claude-3.5-sonnet",
  "gemini-1.5-pro",
  "llama-3.1-70b",
  "mistral-large",
];
const samples = Array.from({ length: 48 }, (_, i) => ({
  id:
    ["tr_8f3a2b91", "tr_7e2c9a45", "tr_6d1b8f32"][i] ||
    "tr_" + (0xfa208e27 - i * 19831179).toString(16),
  team: ["Customer Support", "Growth", "Payments", "Search", "Logistics"][
    i % 5
  ],
  provider: names[i % 5],
  model: models[i % 5],
  tokens: [1248, 856, 2104, 563, 1850][i % 5],
  cost: [0.42, 0.68, 0.35, 0.12, 0.19][i % 5],
  latency: [342, 518, 287, 411, 329][i % 5],
  status: i % 11 === 8 ? 503 : 200,
  cache: i % 4 === 3,
  fallback: i % 9 === 7,
  route: "cheapest",
  source: "Sample",
  age: 3 + i * 13,
}));
export const title = (s: string) =>
  s === "openai" ? "OpenAI" : s === "groq" ? "Groq" : s;
export function Brand({ name }: { name: string }) {
  name = title(name);
  return (
    <span className="brand">
      {logos[name] && <img src={"/" + logos[name] + ".svg"} alt="" />}
      {name}
    </span>
  );
}
export function Table({ rows, go, open, full = false }: any) {
  const [query, set] = useState("");
  const [limit, more] = useState(25);
  const filtered = rows.filter((r: any) =>
    JSON.stringify(r).toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <section className="box table">
      <div className="row tabletop">
        <h3>{full ? "Request traces" : "Recent traces"}</h3>
        {full ? (
          <label className="search">
            <Search size={16} />
            <input
              placeholder="Search traces"
              value={query}
              onChange={(e) => set(e.target.value)}
            />
          </label>
        ) : (
          <button className="link" onClick={() => go("Traces")}>
            View all <ArrowRight />
          </button>
        )}
      </div>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {[
                "Trace ID",
                ...(full ? ["Source"] : []),
                "Team",
                "Provider",
                "Model",
                "Tokens",
                "Cost",
                "Latency",
                "Status",
                "Time",
              ].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.slice(0, full ? limit : 6).map((r: any) => (
              <tr key={r.id} onClick={() => open(r)}>
                <td>
                  <code>{r.age ? r.id : "tr_" + r.id.slice(0, 8)}</code>
                </td>
                {full && <td>{r.source}</td>}
                <td>{r.team}</td>
                <td>
                  <Brand name={r.provider} />
                </td>
                <td>{r.model}</td>
                <td>{r.tokens.toLocaleString("en-US")}</td>
                <td>₹{r.cost.toFixed(r.cost > 0 && r.cost < 0.01 ? 4 : 2)}</td>
                <td>{r.latency} ms</td>
                <td>
                  <span className={"pill " + (r.status >= 400 ? "bad" : "")}>
                    <i />
                    {r.status >= 400 ? "Error" : "Success"}
                  </span>
                </td>
                <td className="muted">
                  {r.age
                    ? r.age < 60
                      ? r.age + "s ago"
                      : Math.floor(r.age / 60) + "m ago"
                    : new Date(r.time).toLocaleTimeString("en-US", {
                        hour12: false,
                      })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!filtered.length && <p className="empty">No matching traces</p>}
      {full && filtered.length > limit && (
        <button onClick={() => more(limit + 25)}>Load more</button>
      )}
    </section>
  );
}
const trend = [
  25, 30, 28, 33, 31, 39, 41, 37, 47, 46, 54, 48, 52, 39, 36, 40, 32, 35, 43,
  47, 44, 57, 60, 55, 69, 67, 74, 61, 57, 60, 47, 44, 50, 48, 54, 66, 62, 70,
  78, 72, 60, 64, 55, 53, 59, 57, 68, 64, 72,
];
function Spark({
  i,
  color,
  data,
}: {
  i: number;
  color: string;
  data?: number[];
}) {
  const series =
    data ||
    [
      [6, 9, 8, 15, 11, 12, 18, 21, 15, 16, 22, 19, 23, 30, 25, 28, 34],
      [6, 9, 8, 13, 18, 11, 15, 14, 22, 21, 17, 24, 28, 24, 31, 29, 36],
      [26, 23, 30, 25, 19, 24, 20, 25, 21, 14, 17, 11, 15, 9, 12, 5, 9],
      [6, 12, 10, 17, 12, 10, 16, 15, 22, 18, 26, 23, 30, 24, 28, 26, 35],
    ][i];
  const points = series
    .map(
      (n, j) =>
        `${(100 * j) / (series.length - 1)},${39 - (34 * n) / Math.max(1, ...series)}`,
    )
    .join(" ");
  return (
    <svg className="spark" viewBox="0 0 100 44" preserveAspectRatio="none">
      <defs>
        <linearGradient id={"s" + i} x2="0" y2="1">
          <stop stopColor={color} stopOpacity=".23" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={"0,44 " + points + " 100,44"} fill={`url(#s${i})`} />
      <polyline
        points={points}
        stroke={color}
        strokeWidth="2"
        fill="none"
        strokeLinejoin="round"
      />
    </svg>
  );
}
export const periods = [
  "Last 24 hours",
  "Last 7 days",
  "Last 30 days",
  "Last hour",
];
export function Dropdown({ value, items, change, children }: any) {
  return (
    <label className="drop">
      {children}
      {value}
      <ChevronDown size={14} />
      <select
        aria-label={value}
        value={value}
        onChange={(e) => change(e.target.value)}
      >
        {items.map((s: string) => (
          <option key={s}>{s}</option>
        ))}
      </select>
    </label>
  );
}
export default function Overview({
  events,
  range,
  go,
  open,
  page,
  sample,
}: any) {
  const [gran, set] = useState("");
  const [now, setNow] = useState(0);
  const idx = periods.indexOf(range),
    hours = [24, 168, 720, 1][idx],
    duration = hours * 3600000;
  useEffect(() => {
    const frame = requestAnimationFrame(() => setNow(Date.now()));
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(timer);
    };
  }, []);
  const opts =
    idx === 3
      ? ["5 min", "15 min"]
      : idx === 0
        ? ["Hourly", "3 hours", "6 hours"]
        : ["Daily", "Weekly"];
  const unit = opts.includes(gran) ? gran : opts[0];
  const count = Math.ceil(
    hours /
      ({
        Hourly: 1,
        "3 hours": 3,
        "6 hours": 6,
        Daily: 24,
        Weekly: 168,
        "5 min": 1 / 12,
        "15 min": 0.25,
      }[unit as string] || 1),
  );
  const rows: any[] = sample
    ? samples
    : events.filter((r: any) => r.time > now - duration);
  const latency = rows.map((r) => r.latency).sort((a, b) => a - b);
  const pct = (n: number) =>
    latency[Math.max(0, Math.ceil(n * latency.length) - 1)] || 0;
  const data = Array.from(
    { length: sample && count === 24 ? 49 : Math.max(2, count) },
    (_, i) => {
      const n = sample && count === 24 ? 48 : Math.max(1, count - 1);
      const time = now - duration + (i * duration) / n;
      const batch = rows.filter(
        (r) =>
          Math.floor(((r.time - now + duration) / duration) * (n + 1)) === i,
      );
      const requests = sample
        ? (trend[Math.round((i * 48) / n)] * 1000 * hours) / (n * 0.5)
        : batch.length;
      return {
        label:
          sample && count === 24
            ? i === 48
              ? "Now"
              : (Math.floor(i / 2) + "").padStart(2, "0") + ":00"
            : new Date(time).toLocaleString(
                "en-US",
                hours > 24
                  ? { month: "short", day: "numeric" }
                  : { hour: "2-digit", minute: "2-digit", hour12: false },
              ),
        Requests: Math.round(requests),
        "Cache hits": sample
          ? Math.round(requests * (0.31 + Math.cos(i * 1.7) * 0.06))
          : batch.filter((r) => r.cache).length,
      };
    },
  );
  const total = sample
    ? ["1.28M", "8.62M", "38.4M", "53.2K"][idx]
    : rows.length.toLocaleString("en-US");
  const sum = rows.reduce((n, r) => n + r.cost, 0);
  const metrics = [
    total,
    sample
      ? ["₹48,250", "₹3.21L", "₹14.5L", "₹2,012"][idx]
      : "₹" + sum.toLocaleString("en-IN", { maximumFractionDigits: 3 }),
    sample ? ["842", "810", "896", "745"][idx] : pct(0.95),
    sample
      ? "34.8%"
      : (
          (rows.filter((r) => r.cache).length / Math.max(1, rows.length)) *
          100
        ).toFixed(1) + "%",
  ];
  const providers = sample
    ? names.slice(0, 5)
    : Array.from(new Set(rows.map((r) => title(r.provider))));
  const shares = sample
    ? [42, 26, 16, 10, 6]
    : providers.map(
        (name) =>
          (rows.filter((r) => title(r.provider) === name).length * 100) /
          rows.length,
      );
  const pie = shares
    .map((s, i) => {
      const start = shares.slice(0, i).reduce((sum, value) => sum + value, 0);
      return `${colors[i]} ${start}% ${start + s}%`;
    })
    .join(",");
  if (page === "Traces") return <Table {...{ rows, go, open }} full />;
  return (
    <>
      <div className="stats">
        {["Total requests", "Total spend", "P95 latency", "Cache hit rate"].map(
          (s, i) => {
            const Icon = [Activity, IndianRupee, Timer, Database][i],
              color = ["#346cf9", "#8954ed", "#f78a26", "#0eb38a"][i],
              Arrow = i === 2 ? ArrowDownRight : ArrowUpRight;
            return (
              <section className="box metric" key={s}>
                <div className="flexline">
                  <span
                    className="tile"
                    style={{ color, background: color + "14" }}
                  >
                    <Icon size={17} />
                  </span>
                  {s}
                </div>
                <strong>
                  {metrics[i]}
                  {i === 2 && <small> ms</small>}
                </strong>
                <Spark
                  i={i}
                  color={color}
                  data={
                    sample
                      ? undefined
                      : data.map((d) => d[i === 3 ? "Cache hits" : "Requests"])
                  }
                />
                <div className="change">
                  {sample ? (
                    <>
                      <b className={i === 1 ? "orange" : ""}>
                        <Arrow size={14} />
                        {["18.6", "12.4", "8.2", "5.3"][i]}%
                      </b>{" "}
                      vs previous period
                    </>
                  ) : (
                    [
                      "Gateway calls",
                      "Metered usage",
                      "P50: " + pct(0.5) + " ms",
                      "Team-isolated cache",
                    ][i]
                  )}
                </div>
              </section>
            );
          },
        )}
      </div>
      <div className="charts">
        <section className="box graph">
          <div className="row">
            <h3>Request volume</h3>
            <Dropdown value={unit} items={opts} change={set} />
          </div>
          <div className="legend">
            <span>
              <i />
              Requests
            </span>
            <span>
              <i />
              Cache hits
            </span>
          </div>
          <div className="plot">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={data}
                margin={{ top: 8, left: -15, right: 15, bottom: 0 }}
              >
                <defs>
                  {colors.slice(0, 2).map((c, i) => (
                    <linearGradient
                      key={c}
                      id={"g" + i}
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop stopColor={c} stopOpacity={0.19} />
                      <stop offset="1" stopColor={c} stopOpacity={0.015} />
                    </linearGradient>
                  ))}
                </defs>
                <CartesianGrid
                  vertical={false}
                  strokeDasharray="4 4"
                  stroke="#e3e6ec"
                />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  tickMargin={10}
                  interval={data.length === 49 ? 7 : "preserveStartEnd"}
                  minTickGap={28}
                />
                <YAxis
                  tickFormatter={(v) => (v >= 1000 ? v / 1000 + "k" : v)}
                  axisLine={false}
                  tickLine={false}
                  tickMargin={8}
                  allowDecimals={false}
                />
                <Tooltip
                  contentStyle={{ borderRadius: 10, borderColor: "#eee" }}
                />
                <Area
                  type="monotone"
                  isAnimationActive={false}
                  dataKey="Requests"
                  stroke={colors[0]}
                  strokeWidth={2.4}
                  fill="url(#g0)"
                />
                <Area
                  type="monotone"
                  isAnimationActive={false}
                  dataKey="Cache hits"
                  stroke={colors[1]}
                  strokeWidth={2.2}
                  fill="url(#g1)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
        <section className="box share">
          <h3>Provider distribution</h3>
          <div
            className="ring"
            style={{ background: pie ? `conic-gradient(${pie})` : "#eee" }}
          >
            <div>
              <strong>{total}</strong>Requests
            </div>
          </div>
          <div className="breakdown">
            {providers.map((p, i) => (
              <div key={p}>
                <i style={{ background: colors[i] }} />
                <Brand name={p} />
                <b>{+shares[i].toFixed(1)}%</b>
              </div>
            ))}
          </div>
        </section>
      </div>
      {!sample && (
        <section className="box padded">
          <h3>
            P50 {pct(0.5)} ms · P95 {pct(0.95)} ms · Error rate{" "}
            {(
              (100 * rows.filter((r) => r.status >= 400).length) /
              Math.max(1, rows.length)
            ).toFixed(1)}
            %
          </h3>
          <p>Spend by team</p>
          {Array.from(new Set(rows.map((r) => r.team))).map((t) => (
            <div className="row" key={t}>
              {t}
              <b>
                ₹
                {rows
                  .filter((r) => r.team === t)
                  .reduce((n, r) => n + r.cost, 0)
                  .toFixed(5)}
              </b>
            </div>
          ))}
        </section>
      )}
      <Table {...{ rows, go, open }} />
    </>
  );
}
