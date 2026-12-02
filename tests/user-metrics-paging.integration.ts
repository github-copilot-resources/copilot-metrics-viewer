// npm test -- --run --config tests/user-metrics-paging.config.ts
// Requires Docker with postgres:16-alpine; owns its container and random loopback port.
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closePool, getPool, initSchema } from '../server/storage/db';
import { getUserMetricsByDateRange } from '../server/storage/user-metrics-storage';
import { saveUserDayMetricsBatch } from '../server/storage/user-day-metrics-storage';
import type { UserDayRecord } from '../server/services/github-copilot-usage-api';

let container = '';
const USERS = 1300;
const login = (i: number) => `fake-user-${String(i).padStart(4, '0')}`;
const record = (i: number, day: string): UserDayRecord => ({
  report_start_day: '2026-03-01', report_end_day: '2026-03-31', day,
  organization_id: '1', enterprise_id: '', user_id: i + 1, user_login: login(i),
  user_initiated_interaction_count: 1, code_generation_activity_count: 10, code_acceptance_activity_count: 4,
  loc_suggested_to_add_sum: 0, loc_suggested_to_delete_sum: 0, loc_added_sum: 0, loc_deleted_sum: 0,
  totals_by_ide: [], totals_by_feature: [], totals_by_language_feature: [], totals_by_model_feature: [],
} as unknown as UserDayRecord);

beforeAll(async () => {
  container = execFileSync('docker', [
    'run', '--rm', '-d', '-p', '127.0.0.1::5432',
    '-e', 'POSTGRES_USER=synthetic', '-e', 'POSTGRES_PASSWORD=synthetic-test-only',
    '-e', 'POSTGRES_DB=synthetic', 'postgres:16-alpine',
  ], { encoding: 'utf8' }).trim();
  const binding = execFileSync('docker', ['port', container, '5432/tcp'], { encoding: 'utf8' }).trim();
  expect(binding).toMatch(/^127\.0\.0\.1:\d+$/);
  process.env.DATABASE_URL = `postgres://synthetic:synthetic-test-only@${binding}/synthetic`;
  let ready = false;
  for (let i = 0; i < 60 && !ready; i++) {
    try { await getPool().query('SELECT 1'); ready = true; } catch { await new Promise(r => setTimeout(r, 250)); }
  }
  expect(ready).toBe(true);
  await initSchema();
  // Two days per user so paging has to group rows by user, not slice raw rows.
  const records = Array.from({ length: USERS }, (_, i) => [record(i, '2026-03-10'), record(i, '2026-03-11')]).flat();
  await saveUserDayMetricsBatch('organization', 'fake-org', records);
}, 60_000);

afterAll(async () => {
  await closePool();
  delete process.env.DATABASE_URL;
  if (container) execFileSync('docker', ['rm', '-f', container], { stdio: 'ignore' });
});

describe('getUserMetricsByDateRange paging in real isolated PostgreSQL', () => {
  const range = ['2026-03-01', '2026-03-31'] as const;

  it('returns whole users per page in stable order with the full user count', async () => {
    const first = await getUserMetricsByDateRange('organization', 'fake-org', ...range, { limit: 500, offset: 0 });
    const last = await getUserMetricsByDateRange('organization', 'fake-org', ...range, { limit: 500, offset: 1000 });
    expect(first?.totalUsers).toBe(USERS);
    expect(first?.userTotals).toHaveLength(500);
    expect(first?.userTotals[0]).toMatchObject({ login: login(0), total_active_days: 2, code_generation_activity_count: 20 });
    expect(last?.userTotals.map(u => u.login)).toEqual(Array.from({ length: 300 }, (_, k) => login(1000 + k)));
  });

  it('pages tile the roster with no gaps or duplicates', async () => {
    const seen: string[] = [];
    for (let offset = 0; offset < USERS; offset += 500) {
      const page = await getUserMetricsByDateRange('organization', 'fake-org', ...range, { limit: 500, offset });
      seen.push(...page!.userTotals.map(u => u.login));
    }
    expect(seen).toHaveLength(USERS);
    expect(new Set(seen).size).toBe(USERS);
  });

  it('filters to a single login and an out-of-range offset yields an empty page with the total', async () => {
    const one = await getUserMetricsByDateRange('organization', 'fake-org', ...range, { limit: 1, offset: 0, userLogin: login(42) });
    expect(one?.totalUsers).toBe(1);
    expect(one?.userTotals.map(u => u.login)).toEqual([login(42)]);
    const beyond = await getUserMetricsByDateRange('organization', 'fake-org', ...range, { limit: 500, offset: 5000 });
    expect(beyond).toMatchObject({ userTotals: [], totalUsers: USERS });
  });

  it('pages the default latest window too', async () => {
    const latest = await getUserMetricsByDateRange('organization', 'fake-org', undefined, undefined, { limit: 10, offset: 10 });
    expect(latest?.totalUsers).toBe(USERS);
    expect(latest?.userTotals.map(u => u.login)).toEqual(Array.from({ length: 10 }, (_, k) => login(10 + k)));
  });
});
