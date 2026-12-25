import "dotenv/config";
import { db } from "@/db";
import { jobs } from "@/db/schema";
import { eq } from "drizzle-orm";
import { evaluate } from "@/lib/evaluate";
async function run() {
  if (!process.env.TOMATO_GATEWAY_URL || !process.env.TOMATO_SERVICE_TOKEN)
    throw Error("Set TOMATO_GATEWAY_URL and TOMATO_SERVICE_TOKEN");
  do {
    const [job] = await db
      .select()
      .from(jobs)
      .where(eq(jobs.status, "Queued"))
      .orderBy(jobs.time)
      .limit(1);
    if (job) {
      const { team, versions, dataset } = job.data as any;
      await evaluate(job.id, team, versions, dataset);
    } else await new Promise((r) => setTimeout(r, 1000));
  } while (true);
}
run().catch(() => {
  console.error("Eval worker stopped");
  process.exitCode = 1;
});
