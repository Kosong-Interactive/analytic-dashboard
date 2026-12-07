import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

import { eq } from "drizzle-orm";

import { createDatabaseConnection } from "../client";
import { appSnapshots, chartEntries, marketOpportunities, researchRuns } from "../schema/index";
import type { DatabaseExecutor } from "./executor";
import { recordOpportunityDecision, recordResearchRun, type OpportunityRowInput } from "./research";
import { pruneAppSnapshots, pruneChartEntries, pruneResearchRuns } from "./retention";
import { persistChartEntries, persistStoreApps, type PersistableStoreApp } from "./store-app-persistence";

// Needs a migrated PostgreSQL. Every test rolls back, so nothing is left behind.
const connectionString = process.env.TEST_DATABASE_URL;
const connection = connectionString ? createDatabaseConnection(connectionString) : null;

class Rollback extends Error {}

async function inRolledBackTransaction(run: (tx: DatabaseExecutor) => Promise<void>): Promise<void> {
  const database = connection?.db;
  assert.ok(database);
  await assert.rejects(
    () =>
      database.transaction(async (tx) => {
        await run(tx);
        throw new Rollback();
      }),
    Rollback,
  );
}

after(async () => {
  await connection?.client.end();
});

const at = (day: number) => new Date(Date.UTC(2026, 8, day, 12));

const runBase = {
  formulaVersion: "retention-test",
  taxonomyVersion: "taxonomy-test",
  store: "google_play" as const,
  country: "id",
  windowDays: 7,
  trackedGames: 1,
  historyDays: 1,
  freshness: "fresh",
};

function opportunity(key: string): OpportunityRowInput {
  return {
    opportunityKey: key,
    dimensions: [],
    memberCount: 6,
    score: 50,
    reason: null,
    weightCoverage: 0.7,
    confidence: 0.5,
    confidenceBand: "medium",
    insightType: null,
    components: [],
    facts: {},
    comparables: [],
    positives: [],
    counterSignals: [],
    caveats: [],
  };
}

function game(reviewCount: number, day: number): PersistableStoreApp {
  return {
    store: "google_play",
    externalId: "com.retention",
    country: "us",
    locale: "en_US",
    title: "Retention",
    description: null,
    developerName: null,
    developerExternalId: null,
    storeCategory: "GAME_PUZZLE",
    releaseDate: null,
    currentVersion: null,
    iconUrl: null,
    storeUrl: "https://play.google.com/store/apps/details?id=com.retention",
    metadataHash: "c".repeat(64),
    rawMetadata: {},
    snapshot: {
      capturedAt: at(day).toISOString(),
      rating: 4.5,
      ratingCount: reviewCount * 10,
      reviewCount,
      minInstalls: null,
      maxInstalls: null,
      price: null,
      currency: null,
      version: null,
    },
  };
}

describe("retention", { skip: connection === null }, () => {
  it("prunes old research runs but keeps the newest run and runs with a decision", async () => {
    await inRolledBackTransaction(async (tx) => {
      const record = (day: number, hash: string, key: string) =>
        recordResearchRun(tx, {
          run: { ...runBase, asOf: at(day), inputHash: hash },
          opportunities: [opportunity(key)],
        });
      await record(1, "h1", "a");
      const decided = await record(2, "h2", "b");
      await record(3, "h3", "c");
      await record(20, "h4", "d");

      const [opportunityRow] = await tx
        .select({ id: marketOpportunities.id })
        .from(marketOpportunities)
        .where(eq(marketOpportunities.runId, decided.runId ?? ""));
      assert.ok(opportunityRow);
      await recordOpportunityDecision(tx, {
        opportunityId: opportunityRow.id,
        status: "shortlisted",
        note: null,
        owner: null,
        actor: "test",
      });

      const removed = await pruneResearchRuns(tx, { cutoff: at(10) });
      assert.equal(removed, 2);
      const remaining = await tx.select({ hash: researchRuns.inputHash }).from(researchRuns);
      assert.deepEqual(remaining.map((row) => row.hash).sort(), ["h2", "h4"]);

      // The newest run and the run with a decision are kept even when older than the cutoff.
      assert.equal(await pruneResearchRuns(tx, { cutoff: at(28) }), 0);
      assert.equal((await tx.select({ id: researchRuns.id }).from(researchRuns)).length, 2);
    });
  });

  it("keeps the snapshot in force at the cutoff and prunes older ones", async () => {
    await inRolledBackTransaction(async (tx) => {
      await persistStoreApps(tx, [game(100, 1)]);
      await persistStoreApps(tx, [game(110, 3)]);
      await persistStoreApps(tx, [game(120, 5)]);
      await persistStoreApps(tx, [game(130, 20)]);

      const removed = await pruneAppSnapshots(tx, { cutoff: at(10) });
      assert.equal(removed, 2);
      const remaining = await tx.select({ reviews: appSnapshots.reviewCount }).from(appSnapshots);
      assert.deepEqual(remaining.map((row) => row.reviews).sort(), [120, 130]);
      assert.equal(await pruneAppSnapshots(tx, { cutoff: at(10) }), 0);
    });
  });

  it("prunes chart entries older than the cutoff", async () => {
    await inRolledBackTransaction(async (tx) => {
      const stored = await persistStoreApps(tx, [game(100, 1)]);
      const storeAppId = [...stored.storeAppIds.values()][0];
      assert.ok(storeAppId);
      for (const day of [2, 20]) {
        await persistChartEntries(tx, {
          chartType: "TOP_FREE",
          category: "GAME",
          country: "us",
          capturedAt: at(day),
          entries: [{ storeAppId, rank: 3 }],
        });
      }
      assert.equal(await pruneChartEntries(tx, { cutoff: at(10) }), 1);
      const remaining = await tx.select({ id: chartEntries.id }).from(chartEntries);
      assert.equal(remaining.length, 1);
    });
  });
});
