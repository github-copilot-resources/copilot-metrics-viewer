// @vitest-environment node
/**
 * Regression test for GET /api/admin/sync-status.
 *
 * Bug: AdminPanel.vue calls /api/admin/sync-status with the dashboard's
 * scope+identifier in the query string. That triggered the early-return
 * "scoped stats" branch which dropped the `billingCsv` block, causing the
 * "Billing CSV ingest" section to stay hidden even when
 * NUXT_BILLING_ENTERPRISE was configured.
 *
 * Fix: compute billingCsv up front and include it on BOTH response shapes.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { H3Event } from 'h3';

import handler from '../server/api/admin/sync-status.get';

const state = vi.hoisted(() => {
  const data = { query: {} as Record<string, string>, config: {} as Record<string, unknown> };
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler);
  vi.stubGlobal('createError', ({ statusCode, statusMessage }: { statusCode: number; statusMessage: string }) =>
    Object.assign(new Error(statusMessage), { statusCode }));
  vi.stubGlobal('getQuery', () => data.query);
  vi.stubGlobal('useRuntimeConfig', () => data.config);
  return data;
});

function setQuery(q: Record<string, string>) { state.query = q; }
function setConfig(c: Record<string, unknown>) { state.config = c; }

vi.mock('#app/nuxt', () => ({
  useRuntimeConfig: () => state.config,
  defineNuxtPlugin: (handler: unknown) => handler,
}));

const mockGetSyncStats = vi.fn();
const mockGetPending = vi.fn();
const mockGetFailed = vi.fn();
vi.mock('../server/services/sync-service', () => ({
  getSyncStats: (...a: unknown[]) => mockGetSyncStats(...a),
}));
vi.mock('../server/storage/sync-storage', () => ({
  getPendingSyncs: (...a: unknown[]) => mockGetPending(...a),
  getFailedSyncs: (...a: unknown[]) => mockGetFailed(...a),
}));

const mockGetInFlight = vi.fn();
const mockListRecent = vi.fn();
vi.mock('../server/storage/billing-csv-sync-status-storage', () => ({
  getInFlightBillingCsvJob: (...a: unknown[]) => mockGetInFlight(...a),
  listRecentBillingCsvJobs: (...a: unknown[]) => mockListRecent(...a),
}));

describe('GET /api/admin/sync-status — billingCsv presence', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setConfig({ billingEnterprise: 'ghms-mfg-us-app-inno' });
    mockGetInFlight.mockResolvedValue(null);
    mockListRecent.mockResolvedValue([]);
    mockGetSyncStats.mockResolvedValue({ totalDays: 30, syncedDays: 0 });
    mockGetPending.mockResolvedValue([]);
    mockGetFailed.mockResolvedValue([]);
  });

  it('includes billingCsv on the SCOPED branch (scope + githubOrg)', async () => {
    setQuery({ scope: 'organization', githubOrg: 'cody-test-org' });
    const res = await handler({} as H3Event);

    // Regression assertion: this was the bug — billingCsv was undefined
    // because the scoped branch returned early without it.
    expect(res).toHaveProperty('billingCsv');
    expect(res.billingCsv).toEqual({ inFlight: null, recent: [] });

    // Still returns the scoped stats fields.
    expect(res.scope).toBe('organization');
    expect(res.identifier).toBe('cody-test-org');
    expect(res.stats).toBeDefined();
  });

  it('includes billingCsv on the GLOBAL branch (no scope)', async () => {
    setQuery({});
    const res = await handler({} as H3Event);

    expect(res.billingCsv).toEqual({ inFlight: null, recent: [] });
    expect(res.pending).toBe(0);
    expect(res.failed).toBe(0);
  });

  it('returns billingCsv=null when NUXT_BILLING_ENTERPRISE is unset', async () => {
    setConfig({ billingEnterprise: '' });
    setQuery({ scope: 'enterprise', githubEnt: 'octo-ent' });
    const res = await handler({} as H3Event);

    expect(res.billingCsv).toBeNull();
    expect(mockGetInFlight).not.toHaveBeenCalled();
  });
});
