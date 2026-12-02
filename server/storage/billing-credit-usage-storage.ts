/**
 * Storage helpers for billing_credit_usage — line-level rows from the
 * GitHub async billing CSV export.
 *
 * Upserts are idempotent: re-ingesting an overlapping date range updates
 * the numeric columns from the latest CSV (float-precision drift in the
 * 14th decimal is sub-penny and acceptable).
 */

import type { PoolClient } from 'pg';
import { getPool } from './db';

export interface BillingCreditRow {
  enterprise: string;
  date: string;                       // YYYY-MM-DD
  product: string;
  sku: string;
  username: string;                   // '' for un-attributed rows
  organization: string;
  repository: string;
  cost_center_name: string;
  model: string;
  unit_type: string;
  applied_cost_per_quantity: number;
  quantity: number;
  gross_amount: number;
  net_amount: number;
  discount_amount: number;
  aic_quantity: number;
  aic_gross_amount: number;
  total_monthly_quota: number;
  input: number;
  output: number;
  cache_read: number;
  cache_write: number;
}

const UPSERT_COLUMNS = [
  'enterprise', 'date', 'product', 'sku', 'username',
  'organization', 'repository', 'cost_center_name', 'model',
  'unit_type', 'applied_cost_per_quantity', 'quantity',
  'gross_amount', 'net_amount', 'discount_amount',
  'aic_quantity', 'aic_gross_amount', 'total_monthly_quota',
  'input', 'output', 'cache_read', 'cache_write',
] as const;

// PostgreSQL allows at most 65,535 bind parameters per statement (22 per row).
const UPSERT_CHUNK_SIZE = 2000;

/**
 * Bulk upsert. Rows MUST all be for the same enterprise (no cross-tenant mixing).
 * Uses multi-row INSERT ... ON CONFLICT statements in chunks of UPSERT_CHUNK_SIZE rows
 * to stay under PostgreSQL's bind-parameter limit.
 *
 * **PK collapse:** the input CSV can contain multiple rows that share the same
 * primary key `(enterprise, date, sku, username, organization, repository,
 * model)` but differ in non-PK columns — most commonly `cost_center_name`
 * (a user can be charged across multiple cost centers in one day) or
 * `unit_type` variants. Postgres rejects such batches with
 * `ON CONFLICT DO UPDATE command cannot affect row a second time`, so we
 * collapse them in-memory first:
 *   - Numeric columns are SUMmed (quantity, *_amount, aic_*, total_monthly_quota,
 *     input, output, cache_read, cache_write)
 *   - applied_cost_per_quantity takes MAX (peak price for the period)
 *   - cost_center_name takes the first non-empty value (cost-center detail is
 *     surfaced via a dedicated billing.cost_center_name=… filter when needed;
 *     the rolled-up PK row should still have a sensible label)
 *
 * Returns the number of rows actually written (Postgres counts inserts+updates
 * the same way through `rowCount`). Pass the transaction's client when this
 * write must be atomic with a range deletion; standalone calls use the pool.
 */
export async function upsertBillingCreditRows(rows: BillingCreditRow[], client?: PoolClient): Promise<number> {
  if (rows.length === 0) return 0;

  rows = collapseByPrimaryKey(rows);

  const db = client ?? getPool();

  const updateSet = UPSERT_COLUMNS
    .filter(c => !['enterprise', 'date', 'sku', 'username', 'organization', 'repository', 'model'].includes(c))
    .map(c => `${c} = EXCLUDED.${c}`)
    .concat(['ingested_at = NOW()'])
    .join(', ');

  // Rows are collapsed by PK first, so chunks never contain duplicate keys.
  // Chunks run sequentially on the same db handle, preserving the caller's transaction.
  let written = 0;
  for (let start = 0; start < rows.length; start += UPSERT_CHUNK_SIZE) {
    const chunk = rows.slice(start, start + UPSERT_CHUNK_SIZE);
    const valuesSql: string[] = [];
    const params: unknown[] = [];
    chunk.forEach((row, i) => {
      const base = i * UPSERT_COLUMNS.length;
      const placeholders = UPSERT_COLUMNS.map((_, j) => `$${base + j + 1}`).join(',');
      valuesSql.push(`(${placeholders})`);
      params.push(
        row.enterprise, row.date, row.product, row.sku, row.username,
        row.organization, row.repository, row.cost_center_name, row.model,
        row.unit_type, row.applied_cost_per_quantity, row.quantity,
        row.gross_amount, row.net_amount, row.discount_amount,
        row.aic_quantity, row.aic_gross_amount, row.total_monthly_quota,
        row.input, row.output, row.cache_read, row.cache_write,
      );
    });

    const sql = `
      INSERT INTO billing_credit_usage (${UPSERT_COLUMNS.join(',')})
      VALUES ${valuesSql.join(',')}
      ON CONFLICT (enterprise, date, sku, username, organization, repository, model)
      DO UPDATE SET ${updateSet}
    `;

    const result = await db.query(sql, params);
    written += result.rowCount ?? chunk.length;
  }
  return written;
}

/**
 * Collapse rows that share the upsert primary key. Pure / exported for tests.
 *
 * Order-independent: callers may pass rows in any order; the returned array
 * is sorted by `(date, sku, username, organization, repository, model)` for
 * deterministic test assertions.
 */
export function collapseByPrimaryKey(rows: BillingCreditRow[]): BillingCreditRow[] {
  if (rows.length <= 1) return rows;

  const byKey = new Map<string, BillingCreditRow>();
  for (const r of rows) {
    const key = [
      r.enterprise, r.date, r.sku, r.username,
      r.organization, r.repository, r.model,
    ].join('\x1f');
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...r });
      continue;
    }
    existing.quantity            += r.quantity;
    existing.gross_amount        += r.gross_amount;
    existing.net_amount          += r.net_amount;
    existing.discount_amount     += r.discount_amount;
    existing.aic_quantity        += r.aic_quantity;
    existing.aic_gross_amount    += r.aic_gross_amount;
    existing.total_monthly_quota += r.total_monthly_quota;
    existing.input              += r.input;
    existing.output             += r.output;
    existing.cache_read         += r.cache_read;
    existing.cache_write        += r.cache_write;
    if (r.applied_cost_per_quantity > existing.applied_cost_per_quantity) {
      existing.applied_cost_per_quantity = r.applied_cost_per_quantity;
    }
    if (!existing.cost_center_name && r.cost_center_name) {
      existing.cost_center_name = r.cost_center_name;
    }
    // unit_type / product should be identical for the same SKU; if not,
    // keep the first one seen.
  }

  return [...byKey.values()].sort((a, b) => {
    const ka = `${a.date}|${a.sku}|${a.username}|${a.organization}|${a.repository}|${a.model}`;
    const kb = `${b.date}|${b.sku}|${b.username}|${b.organization}|${b.repository}|${b.model}`;
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
}

/**
 * Delete every row for an (enterprise, date-range) window. Used by ingester
 * before re-upserting so a row that DISAPPEARS from the CSV (e.g. correction
 * upstream) doesn't linger forever. Wrapped in the same transaction as the
 * upsert by the caller.
 */
export async function deleteBillingCreditRowsForRange(
  enterprise: string,
  startDate: string,
  endDate: string,
  client?: PoolClient,
): Promise<number> {
  const db = client ?? getPool();
  const result = await db.query(
    `DELETE FROM billing_credit_usage
     WHERE enterprise = $1 AND date >= $2 AND date <= $3`,
    [enterprise, startDate, endDate],
  );
  return result.rowCount ?? 0;
}

/** Total row count for a given enterprise (mainly for tests / admin overview). */
export async function countBillingCreditRows(enterprise: string): Promise<number> {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS n FROM billing_credit_usage WHERE enterprise = $1`,
    [enterprise],
  );
  return rows[0]?.n ?? 0;
}
