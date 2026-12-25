import {
  pgTable,
  text,
  jsonb,
  integer,
  doublePrecision,
  bigint,
  boolean,
} from "drizzle-orm/pg-core";
const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());
const time = () =>
  bigint("time", { mode: "number" })
    .notNull()
    .$defaultFn(() => Date.now());
export const teams = pgTable("teams", {
  id: id(),
  name: text().notNull(),
  key: text().unique().notNull(),
  rpm: integer().notNull().default(120),
  budget: doublePrecision().notNull().default(5000),
  limit: bigint({ mode: "number" }).notNull().default(10000000),
  spent: doublePrecision().notNull().default(0),
  tokens: bigint({ mode: "number" }).notNull().default(0),
  blocked: text().array().notNull().default([]),
  policy: text().notNull().default("cheapest"),
  threshold: doublePrecision().notNull().default(0.94),
  ttl: integer().notNull().default(900),
  requests: jsonb().$type<number[]>().notNull().default([]),
});
export const traces = pgTable("traces", {
  id: id(),
  time: time(),
  team: text().notNull(),
  provider: text().notNull(),
  model: text().notNull(),
  route: text().notNull(),
  tokens: integer().notNull(),
  cost: doublePrecision().notNull(),
  latency: integer().notNull(),
  cache: boolean().notNull(),
  fallback: boolean().notNull(),
  status: integer().notNull(),
  source: text().notNull(),
  detail: text().notNull(),
});
export const prompts = pgTable("prompts", {
  id: id(),
  time: time(),
  name: text().notNull(),
  version: integer().notNull(),
  body: text().notNull(),
  live: boolean().notNull().default(false),
});
export const jobs = pgTable("jobs", {
  id: id(),
  time: time(),
  name: text().notNull(),
  status: text().notNull(),
  data: jsonb().notNull(),
  results: jsonb(),
});
export const orders = pgTable("orders", {
  id: id(),
  amount: integer().notNull(),
  state: text().notNull(),
});
