const DAY_MS = 86_400_000;

/** Research evidence is bulky (about 270 KB per storefront per run) and each run supersedes the last. */
export const RESEARCH_RETENTION_DAYS = 3;
/** The trend window reads 14 days back (2 x 7); one extra day keeps its edge intact. */
export const OBSERVATION_RETENTION_DAYS = 15;

export interface RetentionStore {
  pruneResearchRuns(cutoff: Date): Promise<number>;
  pruneAppSnapshots(cutoff: Date): Promise<number>;
  pruneChartEntries(cutoff: Date): Promise<number>;
}

export interface RetentionSummary {
  researchRuns: number;
  appSnapshots: number;
  chartEntries: number;
}

/** Deletes data past its retention. Rerunning is safe: nothing older than the cutoff is left to delete. */
export async function runRetention(
  store: RetentionStore,
  options: { now: Date; dryRun?: boolean },
): Promise<{ cutoffs: { research: Date; observations: Date }; summary: RetentionSummary | null }> {
  const cutoffs = {
    research: new Date(options.now.getTime() - RESEARCH_RETENTION_DAYS * DAY_MS),
    observations: new Date(options.now.getTime() - OBSERVATION_RETENTION_DAYS * DAY_MS),
  };
  if (options.dryRun) return { cutoffs, summary: null };

  const summary: RetentionSummary = {
    researchRuns: await store.pruneResearchRuns(cutoffs.research),
    appSnapshots: await store.pruneAppSnapshots(cutoffs.observations),
    chartEntries: await store.pruneChartEntries(cutoffs.observations),
  };
  return { cutoffs, summary };
}
