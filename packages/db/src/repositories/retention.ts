import { sql } from "drizzle-orm";

import type { DatabaseExecutor } from "./executor";

/**
 * Retention for the tables that grow every run. Each function deletes in bounded batches so a
 * first catch-up run stays within statement time limits, and is safe to rerun: once the cutoff is
 * reached, a rerun deletes nothing.
 */

const BATCH_SIZE = 5_000;
const RUN_BATCH_SIZE = 50;

async function deleteInBatches(db: DatabaseExecutor, batch: () => Promise<number>): Promise<number> {
  let total = 0;
  for (;;) {
    const deleted = await batch();
    total += deleted;
    if (deleted === 0) return total;
  }
}

function countOf(rows: ReadonlyArray<{ n: number }>): number {
  return rows[0]?.n ?? 0;
}

/**
 * Deletes research runs older than `cutoff` (cascading to their opportunities). Kept regardless of
 * age: the newest run per storefront, formula, and status (the dashboard reads those), and any run
 * with a team decision or research brief on one of its opportunities (those cascade-delete).
 */
export async function pruneResearchRuns(db: DatabaseExecutor, input: { cutoff: Date }): Promise<number> {
  const cutoff = input.cutoff.toISOString();
  return deleteInBatches(db, async () =>
    countOf(
      await db.execute<{ n: number }>(sql`
        with doomed as (
          select r.id
          from research_runs r
          where r.as_of < ${cutoff}::timestamptz
            and not exists (
              select 1 from research_runs newer
              where newer.store = r.store
                and newer.country = r.country
                and newer.formula_version = r.formula_version
                and newer.status = r.status
                and (newer.as_of, newer.created_at) > (r.as_of, r.created_at)
            )
            and not exists (
              select 1
              from market_opportunities o
              left join opportunity_decisions d on d.opportunity_id = o.id
              left join opportunity_research_briefs b on b.opportunity_id = o.id
              where o.run_id = r.id and (d.id is not null or b.id is not null)
            )
          limit ${RUN_BATCH_SIZE}
        ), removed as (
          delete from research_runs where id in (select id from doomed) returning 1
        )
        select count(*)::int as n from removed
      `),
    ),
  );
}

/**
 * Deletes snapshots older than `cutoff`, except the newest one per listing before it: snapshots
 * are stored on change, so that row is the reading in force at the start of the history window.
 */
export async function pruneAppSnapshots(db: DatabaseExecutor, input: { cutoff: Date }): Promise<number> {
  const cutoff = input.cutoff.toISOString();
  return deleteInBatches(db, async () =>
    countOf(
      await db.execute<{ n: number }>(sql`
        with doomed as (
          select s.id
          from app_snapshots s
          where s.captured_at < ${cutoff}::timestamptz
            and exists (
              select 1 from app_snapshots newer
              where newer.store_app_id = s.store_app_id
                and newer.captured_at > s.captured_at
                and newer.captured_at < ${cutoff}::timestamptz
            )
          limit ${BATCH_SIZE}
        ), removed as (
          delete from app_snapshots where id in (select id from doomed) returning 1
        )
        select count(*)::int as n from removed
      `),
    ),
  );
}

/** Deletes chart observations older than `cutoff`; ranks are only read inside the history window. */
export async function pruneChartEntries(db: DatabaseExecutor, input: { cutoff: Date }): Promise<number> {
  const cutoff = input.cutoff.toISOString();
  return deleteInBatches(db, async () =>
    countOf(
      await db.execute<{ n: number }>(sql`
        with doomed as (
          select id from chart_entries where captured_at < ${cutoff}::timestamptz limit ${BATCH_SIZE}
        ), removed as (
          delete from chart_entries where id in (select id from doomed) returning 1
        )
        select count(*)::int as n from removed
      `),
    ),
  );
}
