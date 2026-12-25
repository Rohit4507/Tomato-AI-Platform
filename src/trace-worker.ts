import "dotenv/config";
import { processTraceOutbox } from "@/lib/trace-pipeline";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function run() {
  for (;;) {
    try {
      const processed = await processTraceOutbox(200);
      if (!processed) await wait(250);
    } catch {
      await wait(1000);
    }
  }
}

run().catch(() => {
  console.error("Trace worker stopped");
  process.exitCode = 1;
});
