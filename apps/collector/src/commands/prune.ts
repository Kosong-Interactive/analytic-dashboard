import { resolve } from "node:path";
import { parseArgs } from "node:util";

import { createDatabaseConnection, pruneAppSnapshots, pruneChartEntries, pruneResearchRuns } from "@analytic-dashboard/db";
import { config as loadEnv } from "dotenv";

import { runRetention, type RetentionStore } from "../jobs/retention.js";
import { getRepositoryRoot } from "../runtime/config.js";

/**
 * Applies the retention policy (research runs, app snapshots, chart entries). `--dry-run` prints
 * the cutoffs without deleting. Safe to rerun.
 */
export async function runPruneCommand(argv: string[]): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { "dry-run": { type: "boolean", default: false } } });
  const dryRun = values["dry-run"] === true;

  loadEnv({ path: resolve(getRepositoryRoot(), ".env.local"), quiet: true });
  const connectionString = process.env.DATABASE_URL || process.env.DIRECT_URL;
  if (!connectionString) throw new Error("Set DATABASE_URL in the repository root .env.local.");
  const { db, client } = createDatabaseConnection(connectionString);

  const store: RetentionStore = {
    pruneResearchRuns: (cutoff) => pruneResearchRuns(db, { cutoff }),
    pruneAppSnapshots: (cutoff) => pruneAppSnapshots(db, { cutoff }),
    pruneChartEntries: (cutoff) => pruneChartEntries(db, { cutoff }),
  };

  try {
    const { cutoffs, summary } = await runRetention(store, { now: new Date(), dryRun });
    console.info(
      JSON.stringify({
        event: "prune",
        dryRun,
        researchCutoff: cutoffs.research.toISOString(),
        observationCutoff: cutoffs.observations.toISOString(),
        deleted: summary,
      }),
    );
    return 0;
  } finally {
    await client.end();
  }
}
