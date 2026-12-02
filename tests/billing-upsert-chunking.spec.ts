// @vitest-environment node
/**
 * Regression test for #487: a single multi-row INSERT with 22 params/row
 * exceeds PostgreSQL's 65,535 bind-parameter limit at ~2,979 rows.
 */

import { describe, it, expect, vi } from 'vitest';

vi.mock('../server/storage/db', () => ({
  getPool: () => { throw new Error('pool must not be used when a client is passed'); },
  initSchema: vi.fn(),
  closePool: vi.fn(),
}));

import {
  upsertBillingCreditRows,
  type BillingCreditRow,
} from '../server/storage/billing-credit-usage-storage';

function row(i: number): BillingCreditRow {
  return {
    enterprise: 'ent', date: '2026-04-15', product: 'copilot', sku: 'copilot_ai_credit',
    username: `user-${i}`, organization: 'org', repository: '', cost_center_name: '',
    model: 'gpt-4o', unit_type: 'credits', applied_cost_per_quantity: 0.04,
    quantity: 1, gross_amount: 1, net_amount: 1, discount_amount: 0,
    aic_quantity: 1, aic_gross_amount: 1, total_monthly_quota: 0,
    input: 0, output: 0, cache_read: 0, cache_write: 0,
  };
}

describe('upsertBillingCreditRows chunking (#487)', () => {
  it('keeps every statement under the Postgres parameter limit and writes all rows via the passed client', async () => {
    const calls: { sql: string; params: unknown[] }[] = [];
    const client = {
      query: vi.fn(async (sql: string, params: unknown[]) => {
        calls.push({ sql, params });
        return { rowCount: params.length / 22 };
      }),
    };

    const total = 3500;
    const written = await upsertBillingCreditRows(
      Array.from({ length: total }, (_, i) => row(i)),
      client as never,
    );

    expect(calls.length).toBeGreaterThan(1);
    for (const c of calls) expect(c.params.length).toBeLessThanOrEqual(65535);
    expect(calls.reduce((n, c) => n + c.params.length / 22, 0)).toBe(total);
    expect(written).toBe(total);
  });

  it('collapses duplicate keys before chunking', async () => {
    const client = { query: vi.fn(async (_s: string, p: unknown[]) => ({ rowCount: p.length / 22 })) };
    const rows = [...Array.from({ length: 3000 }, (_, i) => row(i)), ...Array.from({ length: 3000 }, (_, i) => row(i))];
    expect(await upsertBillingCreditRows(rows, client as never)).toBe(3000);
  });
});
