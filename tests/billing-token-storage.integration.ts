// npm test -- --run --config tests/billing-token-storage.config.ts
// Requires Docker with postgres:16-alpine; owns its container and random loopback
// port. Never connects to a configured application database.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { closePool, getPool, initSchema } from '../server/storage/db';
import { aggregateForBilling, aggregateForBillingByUser, resolveWindow } from '../server/services/billing-credit-reader';
import { parseBillingCsv } from '../server/services/billing-csv-parser';
import { deleteBillingCreditRowsForRange, upsertBillingCreditRows } from '../server/storage/billing-credit-usage-storage';
import { createBillingCsvJob, getBillingCsvJob } from '../server/storage/billing-csv-sync-status-storage';
import { runBillingCsvIngester } from '../server/services/billing-csv-ingester';
import { getStoredBillingUserPage } from '../server/services/billing-user-page';

let container = '';
const tokenColumns = ['input', 'output', 'cache_read', 'cache_write'] as const;
const csv = readFileSync(resolve(__dirname, 'fixtures', 'billing-token-usage.synthetic.csv'), 'utf8');
const parsed = parseBillingCsv(csv)[0]!;
const row = { enterprise: 'synthetic-enterprise', ...parsed };

beforeAll(async () => {
  container = execFileSync('docker', [
    'run', '--rm', '-d', '-p', '127.0.0.1::5432',
    '-e', 'POSTGRES_USER=synthetic', '-e', 'POSTGRES_PASSWORD=synthetic-test-only',
    '-e', 'POSTGRES_DB=synthetic', 'postgres:16-alpine',
  ], { encoding: 'utf8' }).trim();
  const binding = execFileSync('docker', ['port', container, '5432/tcp'], { encoding: 'utf8' }).trim();
  expect(binding).toMatch(/^127\.0\.0\.1:\d+$/);
  process.env.DATABASE_URL = `postgres://synthetic:synthetic-test-only@${binding}/synthetic`;
  getPool().options.max = 2;
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      await getPool().query('SELECT 1');
      ready = true;
      break;
    } catch {
      await new Promise(resolve => setTimeout(resolve, 250));
    }
  }
  expect(ready).toBe(true);
}, 30_000);

afterAll(async () => {
  await closePool();
  delete process.env.DATABASE_URL;
  if (container) execFileSync('docker', ['rm', '-f', container], { stdio: 'ignore' });
});

describe('monthly quota in real PostgreSQL', () => {
  it('uses the mode over enterprise rows, not inflated duplicate-key rows or other periods', async () => {
    await initSchema();
    const pool = getPool();
    await pool.query('TRUNCATE billing_credit_usage');
    const base = { ...row, date: '2026-11-01', total_monthly_quota: 1900, aic_quantity: 10 };
    const normal = Array.from({ length: 10 }, (_, i) => ({ ...base, username: `quota-user-${i}` }));
    const outliers = ['a', 'b'].flatMap(username => [
      { ...base, username }, { ...base, username, cost_center_name: 'other' },
    ]);
    await upsertBillingCreditRows([...normal, ...outliers, { ...base, date: '2026-10-01', total_monthly_quota: 9000 }]);
    const result = await aggregateForBilling(row.enterprise, {
      startDate: '2026-11-01', endDate: '2026-11-30', timePeriod: { year: 2026, month: 11 },
    });
    expect(result.monthlyQuota).toBe(1900);
    expect(result.quotaUsedCredits).toBe(140);
    const filtered = await aggregateForBilling(row.enterprise, {
      startDate: '2026-11-01', endDate: '2026-11-30', timePeriod: { year: 2026, month: 11 },
    }, { user: 'a' });
    expect(filtered).toMatchObject({ monthlyQuota: 1900, quotaUsedCredits: 20 });
    await pool.query('TRUNCATE billing_credit_usage');
    await upsertBillingCreditRows([{ ...base, username: 'tie-a' }, { ...base, username: 'tie-b', total_monthly_quota: 3800 }]);
    const tie = await aggregateForBilling(row.enterprise, {
      startDate: '2026-11-01', endDate: '2026-11-30', timePeriod: { year: 2026, month: 11 },
    });
    expect(tie.monthlyQuota).toBe(1900);
    await pool.query('TRUNCATE billing_credit_usage');
  });
});

describe('model-filtered stored billing in real PostgreSQL', () => {
  it('filters before pagination without filtering all-model token rankings', async () => {
    await initSchema();
    const pool = getPool();
    await pool.query('TRUNCATE billing_credit_usage, user_day_metrics, billing_csv_sync_status');
    await pool.query(`
      INSERT INTO user_day_metrics(scope, identifier, user_login, metrics_date, data) VALUES
      ('organization', 'test-org', 'alice', '2026-06-10', '{"totals_by_cli":{"token_usage":{"prompt_tokens_sum":30}}}'),
      ('organization', 'test-org', 'bob', '2026-06-10', '{}');
      INSERT INTO billing_credit_usage(enterprise, date, product, sku, username, organization, model, quantity, gross_amount, net_amount)
      VALUES ('test-ent', '2026-06-10', 'copilot', 'credits', 'alice', 'test-org', 'model-a', 10, 10, 10),
        ('test-ent', '2026-06-10', 'copilot', 'credits', 'bob', 'test-org', 'model-b', 5, 5, 5);
    `);
    const input = {
      enterprise: 'test-ent', scope: 'organization' as const, identifier: 'test-org',
      window: { startDate: '2026-06-01', endDate: '2026-06-30', timePeriod: { year: 2026, month: 6 } },
      page: 1, limit: 10, sort: 'netAmount', order: 'desc' as const, aliases: {},
    };
    const result = await getStoredBillingUserPage({ ...input, model: 'model-b' });
    expect(result).toMatchObject({
      available: true, total: 1, rows: [{ user: 'bob', credits: 5 }],
    });
    expect(result.available && result.topTokenUsers[0]).toMatchObject({ user: 'alice', tokens: 30 });
    expect(await getStoredBillingUserPage({ ...input, model: 'absent' }))
      .toMatchObject({ available: true, total: 0, rows: [] });
    await pool.query('TRUNCATE billing_credit_usage, user_day_metrics, billing_csv_sync_status');
  });
});

describe('raw billing tokens in real isolated PostgreSQL', () => {
  it('creates fresh columns, collapses duplicate keys and replaces re-ingested values', async () => {
    await initSchema();
    const pool = getPool();
    const { rows: columns } = await pool.query(`
      SELECT column_name, data_type, numeric_scale, column_default, is_nullable
      FROM information_schema.columns
      WHERE table_name = 'billing_credit_usage' AND column_name = ANY($1::text[])
      ORDER BY column_name
    `, [tokenColumns]);
    expect(columns).toHaveLength(4);
    expect(columns.every(c => c.data_type === 'numeric' && c.numeric_scale === null && c.is_nullable === 'NO' && c.column_default === '0')).toBe(true);

    // Include a quote to exercise parameterized writes, not SQL interpolation.
    const first = { ...row, model: "synthetic-model'quoted", input: 10, output: 0.25, cache_read: 30, cache_write: 40 };
    const second = { ...first, cost_center_name: 'synthetic-center', input: 1, output: 0.5, cache_read: 3, cache_write: 4 };
    const read = async () => (await pool.query(
      'SELECT input, output, cache_read, cache_write FROM billing_credit_usage WHERE enterprise = $1 AND model = $2',
      [first.enterprise, first.model],
    )).rows;
    expect(await upsertBillingCreditRows([first, second])).toBe(1);
    expect(await read()).toEqual([{ input: '11', output: '0.75', cache_read: '33', cache_write: '44' }]);
    expect(await upsertBillingCreditRows([first, second])).toBe(1);
    expect(await read()).toEqual([{ input: '11', output: '0.75', cache_read: '33', cache_write: '44' }]);
    await upsertBillingCreditRows([{ ...first, input: 7, output: 8, cache_read: 9, cache_write: 10 }]);
    expect(await read()).toEqual([{ input: '7', output: '8', cache_read: '9', cache_write: '10' }]);
    await deleteBillingCreditRowsForRange(row.enterprise, row.date, row.date);
    await upsertBillingCreditRows([row]);
    const { rows } = await pool.query('SELECT input, output, cache_read, cache_write FROM billing_credit_usage');
    expect(rows).toEqual([{ input: '9007199254740991', output: '123.4567891', cache_read: '0', cache_write: '789' }]);
  });

  it('additively upgrades an existing legacy table and defaults historical tokens to zero', async () => {
    const pool = getPool();
    // Model the exact prior schema by removing only the four added columns.
    for (const column of tokenColumns) {
      await pool.query(`ALTER TABLE billing_credit_usage DROP COLUMN ${column}`);
    }
    await initSchema();
    await initSchema();
    const { rows } = await pool.query('SELECT input, output, cache_read, cache_write, quantity, username FROM billing_credit_usage');
    expect(rows).toEqual([{ input: '0', output: '0', cache_read: '0', cache_write: '0', quantity: '2.000000', username: '' }]);
    await upsertBillingCreditRows([row]);
    const { rows: updated } = await pool.query('SELECT input, output FROM billing_credit_usage');
    expect(updated).toEqual([{ input: '9007199254740991', output: '123.4567891' }]);
  });
});

describe('billing CSV chunk atomicity in real isolated PostgreSQL', () => {
  it.each(['statement', 'commit'])('restores a failed replacement at %s, then retries idempotently', async failurePoint => {
    const pool = getPool();
    expect(pool.options.max).toBeGreaterThanOrEqual(2);
    // Prove two distinct PostgreSQL sessions are available, without assuming
    // which idle connection pool.query will choose.
    const first = await pool.connect();
    const second = await pool.connect();
    try {
      expect((await first.query('SELECT pg_backend_pid() AS pid')).rows[0].pid)
        .not.toBe((await second.query('SELECT pg_backend_pid() AS pid')).rows[0].pid);
    } finally {
      first.release();
      second.release();
    }

    await pool.query('TRUNCATE billing_credit_usage, billing_csv_sync_status');
    const enterprise = "synthetic-enterprise'quoted";
    await upsertBillingCreditRows([
      { ...row, enterprise },
      { ...row, enterprise, model: 'removed-upstream' },
      { ...row, enterprise, date: '2026-10-31' },
      { ...row, enterprise: 'untouched-enterprise' },
    ]);
    const read = async () => (await pool.query(
      'SELECT * FROM billing_credit_usage ORDER BY enterprise, date, model',
    )).rows;
    const before = await read();
    const createJob = () => createBillingCsvJob({
      enterprise, startDate: row.date, endDate: row.date, triggeredBy: 'synthetic-test',
    });

    // Sequences are not rolled back: this proves DELETE and INSERT executed
    // even when the data transaction is correctly rolled back.
    await pool.query(`
      CREATE SEQUENCE synthetic_write_attempts;
      CREATE FUNCTION reject_synthetic_replacement() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM nextval('synthetic_write_attempts');
        IF TG_OP = 'INSERT' THEN
          RAISE EXCEPTION 'synthetic replacement failure';
        END IF;
        RETURN NULL;
      END;
      $$;
      CREATE ${failurePoint === 'commit' ? 'CONSTRAINT' : ''} TRIGGER reject_synthetic_replacement
        AFTER DELETE OR INSERT ON billing_credit_usage
        ${failurePoint === 'commit' ? 'DEFERRABLE INITIALLY DEFERRED' : ''}
        FOR EACH ROW EXECUTE FUNCTION reject_synthetic_replacement();
    `);

    // Only the GitHub transport is stubbed. All storage, transactions and
    // injected failures execute in the disposable PostgreSQL instance.
    const csvLines = csv.trimEnd().split('\n');
    const duplicate = csvLines[1]!.split(',');
    duplicate[duplicate.length - 4] = '0';
    duplicate[duplicate.length - 3] = '0.5';
    duplicate[duplicate.length - 2] = '3';
    duplicate[duplicate.length - 1] = '4';
    const replacementCsv = `${csv.trimEnd()}\n${duplicate.join(',')}\n`;
    const fetchCsv = async (url: string, opts: { method: string }) => {
      if (opts.method === 'POST') return { id: 'synthetic-report', status: 'processing' };
      if (url.endsWith('/reports/synthetic-report')) {
        return { status: 'completed', download_urls: ['https://synthetic.invalid/csv'] };
      }
      if (url === 'https://synthetic.invalid/csv') return replacementCsv;
      throw new Error('Unexpected synthetic request');
    };
    vi.stubGlobal('$fetch', fetchCsv);

    try {
      const failedJob = await createJob();
      const failed = await runBillingCsvIngester({ token: 'synthetic-test-token', jobId: failedJob.id });
      expect(failed.status).toBe('failed');
      expect(failed.errorMessage).toContain('synthetic replacement failure');
      expect(await getBillingCsvJob(failedJob.id)).toMatchObject({
        status: 'failed', rowsIngested: 0,
      });
      expect(Number((await pool.query('SELECT last_value FROM synthetic_write_attempts')).rows[0].last_value))
        .toBeGreaterThanOrEqual(3);
      expect(await read()).toEqual(before);
    } finally {
      await pool.query(`
        DROP TRIGGER reject_synthetic_replacement ON billing_credit_usage;
        DROP FUNCTION reject_synthetic_replacement();
        DROP SEQUENCE synthetic_write_attempts;
      `);
      vi.unstubAllGlobals();
    }

    vi.stubGlobal('$fetch', fetchCsv);
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const job = await createJob();
        expect(await runBillingCsvIngester({ token: 'synthetic-test-token', jobId: job.id }))
          .toMatchObject({ status: 'completed', rowsIngested: 2, downloadUrlCount: 1 });
        expect(await getBillingCsvJob(job.id)).toMatchObject({ status: 'completed', rowsIngested: 2 });
        const after = await read();
        expect(after.filter(r => r.enterprise !== enterprise || r.date.toISOString().slice(0, 10) !== row.date))
          .toEqual(before.filter(r => r.enterprise !== enterprise || r.date.toISOString().slice(0, 10) !== row.date));
        const replaced = after.filter(r => r.enterprise === enterprise && r.date.toISOString().slice(0, 10) === row.date);
        expect(replaced).toHaveLength(1);
        expect(replaced[0]).toMatchObject({
          model: row.model, input: '9007199254740991', output: '123.9567891',
          cache_read: '3', cache_write: '793', quantity: '4.000000',
          aic_quantity: '4.000000', gross_amount: '0.160000', net_amount: '0.160000',
        });
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('large billing CSV upsert in real isolated PostgreSQL', () => {
  it('writes more rows than fit in one 65,535-parameter statement and stays idempotent', async () => {
    const pool = getPool();
    await pool.query('TRUNCATE billing_credit_usage');
    // 4,000 rows x 22 columns = 88,000 bind parameters, above PostgreSQL's limit.
    const rows = Array.from({ length: 4000 }, (_, i) => ({ ...row, username: `bulk-user-${i}` }));
    expect(await upsertBillingCreditRows(rows)).toBe(4000);
    expect(await upsertBillingCreditRows(rows)).toBe(4000);
    const { rows: counted } = await pool.query('SELECT COUNT(*)::int AS n FROM billing_credit_usage');
    expect(counted[0].n).toBe(4000);
  });
});

describe('model-filtered per-user reads in real PostgreSQL', () => {
  it('filters before returning the requested roster and keeps alias mapping', async () => {
    await initSchema();
    await getPool().query('TRUNCATE billing_credit_usage');
    const enterprise = 'synthetic-model-filter';
    const date = '2026-10-25';
    await upsertBillingCreditRows([
      { ...row, enterprise, date, username: 'billing-alias', model: "model'quoted" },
      { ...row, enterprise, date, username: 'billing-alias', model: 'other-model' },
      { ...row, enterprise, date, username: 'other-user', model: 'other-model' },
    ]);
    process.env.NUXT_BILLING_USER_ALIASES = '{"billing-alias":"canonical"}';
    try {
      const result = await aggregateForBillingByUser(enterprise, resolveWindow({ year: 2026, month: 10 }), ['canonical', 'other-user'], { model: "model'quoted" });
      expect(result.usageItems).toHaveLength(1);
      expect(result.usageItems[0]).toMatchObject({ user: 'canonical', model: "model'quoted" });
    } finally {
      delete process.env.NUXT_BILLING_USER_ALIASES;
    }
  });
});

describe('real CSV import to top spenders in PostgreSQL', () => {
  it('ranks imported users and reports missing coverage for another month', async () => {
    const { createServer } = await import('node:http');
    const { once } = await import('node:events');
    const { createApp, createError, defineEventHandler, getQuery, setResponseHeader, toNodeListener } = await import('h3');
    const { buildTopSpendersChartData } = await import('../app/utils/billingTopSpenders');
    const lines = readFileSync(resolve(__dirname, 'fixtures', 'billing-credit-usage.real.csv'), 'utf8').trimEnd().split('\n');
    const fixture = [lines[0], ...lines.slice(1).filter(line => line.startsWith('"2026-06-'))].join('\n');
    const enterprise = 'fixture-enterprise';
    await getPool().query('TRUNCATE billing_credit_usage, billing_csv_sync_status');
    vi.stubGlobal('$fetch', async (url: string, opts: { method: string }) => {
      if (opts.method === 'POST') return { id: 'fixture', status: 'processing' };
      if (url.endsWith('/reports/fixture')) return { status: 'completed', download_urls: ['https://fixture.invalid/csv'] };
      if (url === 'https://fixture.invalid/csv') return fixture;
      throw new Error('Unexpected request');
    });
    const job = await createBillingCsvJob({ enterprise, startDate: '2026-06-01', endDate: '2026-06-30', triggeredBy: 'test' });
    const result = await runBillingCsvIngester({ token: 'test-only', jobId: job.id });
    expect(result.status).toBe('completed');
    expect(result.rowsIngested).toBeGreaterThan(0);
    vi.stubGlobal('defineEventHandler', defineEventHandler);
    vi.stubGlobal('getQuery', getQuery);
    vi.stubGlobal('createError', createError);
    vi.stubGlobal('setResponseHeader', setResponseHeader);
    vi.stubGlobal('useRuntimeConfig', () => ({ billingEnterprise: enterprise, public: {} }));
    const { default: handler } = await import('../server/api/billing-credits-top-users.get');
    const server = createServer(toNodeListener(createApp().use('/api/billing-credits-top-users', handler)));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Missing local listener');
      const base = `http://127.0.0.1:${address.port}/api/billing-credits-top-users?scope=organization&githubOrg=fixture&year=2026&metric=auto`;
      const covered = await fetch(`${base}&month=6`);
      expect(covered.status).toBe(200);
      const ranking = await covered.json();
      expect(ranking.metric).toBe('grossAmount');
      expect(ranking.users.length).toBeGreaterThan(0);
      expect(buildTopSpendersChartData(ranking.users, '#000', ranking.metric)?.labels?.length).toBeGreaterThan(0);
      const missing = await fetch(`${base}&month=7`);
      expect(missing.status).toBe(409);
      expect(await missing.json()).toMatchObject({ data: { reason: 'top-users-requires-db' } });
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
      vi.unstubAllGlobals();
    }
  });
});
