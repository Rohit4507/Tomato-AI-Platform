import { db } from "@/db";
import { traceOutbox, traces } from "@/db/schema";
import { inArray } from "drizzle-orm";
import { sql } from "drizzle-orm";

export type TraceEvent = typeof traces.$inferInsert;

// Durable trace pipeline:
// gateway -> trace_outbox (Postgres queue) -> worker/processor -> traces
//
// The gateway appends a small metadata event to trace_outbox after the
// provider work is complete. A processor claims rows with an atomic
// UPDATE ... SELECT ... FOR UPDATE SKIP LOCKED, inserts them into the
// traces table, and marks them processed. Claims expire after 60s, so a
// crashed processor cannot strand a batch forever. Delivery is
// at-least-once: a crash between the traces insert and the processed mark
// can duplicate a trace, which is preferable to losing observability data.
//
// If the outbox table is unavailable (for example, an older deployment
// that has not run `drizzle-kit push` yet), events fall back to a bounded
// in-memory queue that writes directly to traces.
const fallback: TraceEvent[] = [];
const MAX_FALLBACK = 5000;

async function flushFallback() {
  const batch = fallback.splice(0, 200);
  if (!batch.length) return 0;
  try {
    await db.insert(traces).values(batch);
    return batch.length;
  } catch (error) {
    fallback.unshift(...batch);
    throw error;
  }
}

export async function enqueueTrace(event: TraceEvent) {
  try {
    await db.insert(traceOutbox).values({ time: event.time, payload: event });
  } catch {
    if (fallback.length < MAX_FALLBACK) fallback.push(event);
    await flushFallback().catch(() => undefined);
  }
}

export async function processTraceOutbox(limit = 200) {
  let processed = await flushFallback().catch(() => 0);
  const now = Date.now();
  const staleBefore = now - 60000;
  const result = await db.execute<{
    id: string;
    payload: TraceEvent;
  }>(sql`
    UPDATE trace_outbox AS o
    SET claimed_at = ${now}
    WHERE o.id IN (
      SELECT id
      FROM trace_outbox
      WHERE processed_at IS NULL
        AND (claimed_at IS NULL OR claimed_at < ${staleBefore})
      ORDER BY time ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING o.id, o.payload
  `);
  const claimed = result.rows;
  if (!claimed.length) return processed;
  const ids = claimed.map((row) => row.id);
  try {
    await db.insert(traces).values(claimed.map((row) => row.payload));
  } catch (error) {
    await db
      .update(traceOutbox)
      .set({ claimedAt: null })
      .where(inArray(traceOutbox.id, ids))
      .catch(() => undefined);
    throw error;
  }
  await db
    .update(traceOutbox)
    .set({ claimedAt: null, processedAt: Date.now() })
    .where(inArray(traceOutbox.id, ids));
  processed += claimed.length;
  return processed;
}

const globalForPipeline = globalThis as typeof globalThis & {
  __tomatoTraceProcessor?: ReturnType<typeof setInterval>;
};

export function startTraceProcessor() {
  if (process.env.TOMATO_EXTERNAL_TRACE_WORKER === "true") return;
  if (globalForPipeline.__tomatoTraceProcessor) return;
  const timer = setInterval(() => {
    processTraceOutbox().catch(() => undefined);
  }, 1000);
  timer.unref?.();
  globalForPipeline.__tomatoTraceProcessor = timer;
  processTraceOutbox().catch(() => undefined);
}
