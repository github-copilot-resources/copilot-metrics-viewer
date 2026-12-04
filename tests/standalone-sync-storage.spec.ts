// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newDb } from 'pg-mem';
import { runSync } from '../server/sync-entry';
import { getMetricsByDateRange, getReportDataByDateRange } from '../server/storage/metrics-storage';

const db = newDb();
const Pool = db.adapters.createPg().Pool;
const pool = new Pool();

vi.mock('../server/storage/db', () => ({
  getPool: () => pool,
  initSchema: async () => {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS metrics (
        id SERIAL PRIMARY KEY,
        scope TEXT NOT NULL,
        identifier TEXT NOT NULL,
        team_slug TEXT NOT NULL DEFAULT '',
        metrics_date DATE NOT NULL,
        data JSONB NOT NULL,
        report_data JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (scope, identifier, team_slug, metrics_date)
      )
    `);
  },
  closePool: vi.fn(),
}));
vi.mock('../server/utils/proxy-agent', () => ({ initializeProxyAgent: vi.fn() }));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('standalone sync storage integration', () => {
  it('saves aggregate metrics for the web storage reader without an admin session', async () => {
    vi.stubEnv('NUXT_PUBLIC_SCOPE', 'organization');
    vi.stubEnv('NUXT_PUBLIC_GITHUB_ORG', 'sync-test-org');
    vi.stubEnv('NUXT_PUBLIC_REQUIRE_AUTH', 'true');
    vi.stubEnv('NUXT_PUBLIC_IS_DATA_MOCKED', 'true');
    vi.stubEnv('NUXT_GITHUB_TOKEN', 'integration-only');
    vi.stubEnv('NUXT_GITHUB_APP_ID', '');
    vi.stubEnv('NUXT_GITHUB_APP_PRIVATE_KEY', '');
    vi.stubEnv('NUXT_GITHUB_BILLING_TOKEN', '');
    vi.stubEnv('SYNC_DAYS_BACK', '1');

    await runSync();

    const query = {
      scope: 'organization', scopeIdentifier: 'sync-test-org',
      startDate: '2000-01-01', endDate: '2100-01-01',
    };
    const metrics = await getMetricsByDateRange(query);
    const reports = await getReportDataByDateRange(query.scope, query.scopeIdentifier, query.startDate, query.endDate);
    expect(metrics).toHaveLength(1);
    expect(reports).toHaveLength(1);
    expect(metrics[0]?.date).toBe(reports[0]?.day);

    await runSync();
    expect(await getMetricsByDateRange(query)).toHaveLength(1);
  });
});
