import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { OBSERVATION_RETENTION_DAYS, RESEARCH_RETENTION_DAYS, runRetention, type RetentionStore } from "./retention.js";

const now = new Date("2026-12-10T00:00:00Z");

function fakeStore(calls: string[]): RetentionStore {
  return {
    pruneResearchRuns: async (cutoff) => (calls.push(`research:${cutoff.toISOString()}`), 4),
    pruneAppSnapshots: async (cutoff) => (calls.push(`snapshots:${cutoff.toISOString()}`), 3),
    pruneChartEntries: async (cutoff) => (calls.push(`charts:${cutoff.toISOString()}`), 2),
  };
}

describe("runRetention", () => {
  it("uses the research and observation cutoffs and reports counts", async () => {
    const calls: string[] = [];
    const result = await runRetention(fakeStore(calls), { now });
    assert.equal(result.cutoffs.research.toISOString(), "2026-12-07T00:00:00.000Z");
    assert.equal(result.cutoffs.observations.toISOString(), "2026-11-25T00:00:00.000Z");
    assert.deepEqual(result.summary, { researchRuns: 4, appSnapshots: 3, chartEntries: 2 });
    assert.equal(calls.length, 3);
    assert.equal(RESEARCH_RETENTION_DAYS, 3);
    assert.equal(OBSERVATION_RETENTION_DAYS, 15);
  });

  it("deletes nothing on a dry run", async () => {
    const calls: string[] = [];
    const result = await runRetention(fakeStore(calls), { now, dryRun: true });
    assert.equal(result.summary, null);
    assert.deepEqual(calls, []);
  });
});
