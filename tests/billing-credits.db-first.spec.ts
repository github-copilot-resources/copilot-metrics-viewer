// @vitest-environment node
/**
 * Route-level integration test for the Phase B DB-first branch in
 * GET /api/billing-credits and GET /api/billing-credits-by-user.
 *
 * The pure reader logic is exercised in `billing-credit-reader.spec.ts`.
 * This file pins the WIRING — i.e. that the handlers:
 *   - call decideSource() with the correct enterprise + window
 *   - set X-Data-Source / X-Data-Source-Synced-At headers on hits
 *   - call aggregateForBilling[ByUser] with forwarded filters
 *   - bypass the live $fetch and the billing-token check when DB-mode wins
 *   - fall through to the existing live path when decideSource returns 'live'
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import attributionStress from '../public/mock-data/billing-credits-synthetic-attribution-stress.json';

vi.hoisted(() => {
  (globalThis as any).defineEventHandler = (h: any) => h;
  (globalThis as any).createError = ({ statusCode, statusMessage, data }: { statusCode: number; statusMessage: string; data?: unknown }) => {
    const err: any = new Error(statusMessage);
    err.statusCode = statusCode;
    err.data = data;
    return err;
  };
  (globalThis as any).getQuery = () => (globalThis as any).__test_query || {};
  (globalThis as any).useRuntimeConfig = () => (globalThis as any).__test_config || {};
  (globalThis as any).setResponseHeader = (_e: unknown, k: string, v: string) => {
    const h = (globalThis as any).__test_response_headers || {};
    h[k] = v;
    (globalThis as any).__test_response_headers = h;
  };
  Object.assign(globalThis, { removeResponseHeader: (_e: unknown, k: string) => {
    const headers = Reflect.get(globalThis, '__test_response_headers') as Record<string, string> | undefined;
    if (headers) delete headers[k];
  } });
  (globalThis as any).$fetch = vi.fn();
});

function setQuery(q: Record<string, string | undefined>) { (globalThis as any).__test_query = q; }
function setConfig(c: Record<string, unknown>) { (globalThis as any).__test_config = c; }
function getHeader(name: string): string | undefined {
  return ((globalThis as any).__test_response_headers || {})[name];
}
function resetHeaders() { (globalThis as any).__test_response_headers = {}; }

vi.mock('#app/nuxt', () => ({
  useRuntimeConfig: () => (globalThis as any).__test_config || {},
  defineNuxtPlugin: (h: any) => h,
}));

vi.mock('../server/utils/usage-admin', () => ({
  requireUsageAdmin: vi.fn(async () => undefined),
  isUsageAdminForEvent: vi.fn(async () => true),
  getSessionLoginForFilter: vi.fn(async () => null),
}));

const mockAudit = vi.hoisted(() => vi.fn());
vi.mock('../server/utils/audit', () => ({ emitAuditEvent: mockAudit }));

const mockDecide = vi.fn();
const mockAggregate = vi.fn();
const mockAggregateByUser = vi.fn();
const mockAggregateTopUsers = vi.fn();
vi.mock('../server/storage/db', () => ({
  getPool: vi.fn(),
}));
vi.mock('../server/services/billing-credit-reader', async (importOriginal) => ({
  ...await importOriginal<typeof import('../server/services/billing-credit-reader')>(),
  decideSource: (...a: any[]) => mockDecide(...a),
  aggregateForBilling: (...a: any[]) => mockAggregate(...a),
  aggregateForBillingByUser: (...a: any[]) => mockAggregateByUser(...a),
  aggregateTopBillingUsers: (...a: any[]) => mockAggregateTopUsers(...a),
}));

import billingHandler from '../server/api/billing-credits.get';
import byUserHandler from '../server/api/billing-credits-by-user.get';
import topUsersHandler from '../server/api/billing-credits-top-users.get';
import summaryHandler from '../server/api/billing-summary.get';
import { requireUsageAdmin } from '../server/utils/usage-admin';

const fetchMock = globalThis.$fetch as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  delete process.env.NUXT_BILLING_USER_ALIASES;
  vi.clearAllMocks();
  fetchMock.mockReset();
  resetHeaders();
  setConfig({
    billingEnterprise: 'ent-x',
    githubBillingToken: 'tok',
  });
});

describe('billing audit timing for DB-backed responses', () => {
  it.each([
    ['billing.viewed', billingHandler, mockAggregate],
    ['billing.per_user.viewed', byUserHandler, mockAggregateByUser],
  ])('emits %s only after the database returns', async (name, handler, aggregate) => {
    setQuery({ scope: 'enterprise', githubEnt: 'ent-x', logins: 'alice' });
    mockDecide.mockResolvedValue({ source: 'db', reason: 'covered' });
    let complete!: (value: unknown) => void;
    aggregate.mockReturnValue(new Promise(resolve => { complete = resolve; }));
    const result = handler({} as Parameters<typeof handler>[0]);
    await vi.waitFor(() => expect(aggregate).toHaveBeenCalledOnce());
    expect(mockAudit).not.toHaveBeenCalled();
    complete({ timePeriod: {}, usageItems: [] });
    await result;
    expect(mockAudit).toHaveBeenCalledWith(name, expect.objectContaining({ outcome: 'allow' }), expect.anything());
  });
});

describe('per-user alias failure and privacy contracts', () => {
    it('rejects invalid operator configuration before DB/live reads with a sanitized service error', async () => {
      process.env.NUXT_BILLING_USER_ALIASES = '{"private-fake-handle":42}';
      setQuery({ scope: 'enterprise', githubEnt: 'ent-x', isDataMocked: 'false', logins: 'fake-user' });
      await expect(byUserHandler({} as Parameters<typeof byUserHandler>[0]))
        .rejects.toMatchObject({ statusCode: 503 });
      expect(mockDecide).not.toHaveBeenCalled();
      expect(globalThis.$fetch).not.toHaveBeenCalled();
    });

    it('canonicalizes duplicate requests and fetches each direct/alias billing key only once', async () => {
      process.env.NUXT_BILLING_USER_ALIASES = '{"opaque":"fake-user"}';
      setQuery({ scope: 'enterprise', githubEnt: 'ent-x', isDataMocked: 'false', logins: 'Fake-User,fake-user,opaque' });
      mockDecide.mockResolvedValueOnce({ source: 'live', reason: 'synthetic' });
      fetchMock.mockResolvedValue({ timePeriod: {}, usageItems: [{ netAmount: 1 }] });
      const result = await byUserHandler({} as Parameters<typeof byUserHandler>[0]);
      expect(globalThis.$fetch).toHaveBeenCalledTimes(2);
      expect(result.usageItems.map(item => item.user)).toEqual(['fake-user', 'fake-user']);
      expect(result.usageItems.reduce((sum, item) => sum + item.netAmount, 0)).toBe(2);
    });

    it('does not turn a failed alias request into a successful partial zero/undercharge', async () => {
      process.env.NUXT_BILLING_USER_ALIASES = '{"opaque":"fake-user"}';
      setQuery({ scope: 'enterprise', githubEnt: 'ent-x', isDataMocked: 'false', logins: 'fake-user' });
      setConfig({ billingEnterprise: 'ent-x', githubBillingToken: 'tok', logLevel: 'warn', logFormat: 'json' });
      mockDecide.mockResolvedValueOnce({ source: 'live', reason: 'synthetic' });
      fetchMock
        .mockResolvedValueOnce({ timePeriod: {}, usageItems: [{ netAmount: 1 }] })
        .mockRejectedValueOnce(Object.assign(new Error('SYNTHETIC_PRIVATE_ALIAS_AND_UPSTREAM_PAYLOAD'), {
          statusCode: 503, code: 'ECONNRESET', data: { user: 'opaque', body: 'SYNTHETIC_PRIVATE_BODY' },
        }));
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      try {
        await expect(byUserHandler({ context: { requestId: 'req-alias-reconcile' } } as unknown as Parameters<typeof byUserHandler>[0]))
          .rejects.toMatchObject({ statusCode: 502 });
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(warn).toHaveBeenCalledTimes(1);
        const output = String(warn.mock.calls[0]![0]);
        expect(JSON.parse(output)).toMatchObject({
          level: 'warn', tag: 'billing-credits-by-user', message: 'User billing credits fan-out failed',
          requestId: 'req-alias-reconcile', name: 'Error', statusCode: 503, code: 'ECONNRESET',
        });
        expect(output).not.toContain('SYNTHETIC_PRIVATE');
        expect(output).not.toContain('opaque');
      } finally {
        warn.mockRestore();
      }
    });

    it('does not use caller-supplied logins or aliases to bypass the existing admin gate', async () => {
      setQuery({ scope: 'enterprise', githubEnt: 'ent-x', isDataMocked: 'false', logins: 'someone-else', aliases: '{"x":"someone-else"}' });
      vi.mocked(requireUsageAdmin).mockRejectedValueOnce(Object.assign(new Error('Forbidden'), { statusCode: 403 }));
      await expect(byUserHandler({} as Parameters<typeof byUserHandler>[0]))
        .rejects.toMatchObject({ statusCode: 403 });
      expect(mockDecide).not.toHaveBeenCalled();
      expect(globalThis.$fetch).not.toHaveBeenCalled();
  });
});

describe('GET /api/billing-credits — DB-first branch', () => {
  it('serves an unattributed AI-credit aggregate with consistent native-unit arithmetic in mock mode', async () => {
    setQuery({ scope: 'enterprise', githubEnt: 'octo-demo-ent', isDataMocked: 'true' });
    const response = await billingHandler({} as Parameters<typeof billingHandler>[0]);

    expect(response.usageItems.length).toBeGreaterThan(2);
    for (const item of response.usageItems) {
      expect(item).not.toHaveProperty('user');
      expect(item).not.toHaveProperty('organization');
      expect(item.unitType).toBe('ai-credits');
      for (const kind of ['gross', 'discount', 'net'] as const) {
        expect(item[`${kind}Amount`]).toBeCloseTo(item[`${kind}Quantity`] * item.pricePerUnit, 8);
      }
      expect(item.grossQuantity).toBeCloseTo(item.discountQuantity + item.netQuantity, 8);
      expect(item.grossAmount).toBeCloseTo(item.discountAmount + item.netAmount, 8);
    }
    expect(response.usageItems.some(item => item.grossQuantity > 0 && item.netQuantity === 0)).toBe(true);
    expect(response.usageItems.some(item => item.grossQuantity === 0)).toBe(true);
    expect(mockDecide).not.toHaveBeenCalled();
    expect(requireUsageAdmin).not.toHaveBeenCalled();
  });

  it('keeps the synthetic per-user demo consistent with the aggregate while retaining mixed-unit stress coverage separately', async () => {
    setQuery({ scope: 'enterprise', githubEnt: 'octo-demo-ent', isDataMocked: 'true' });
    const response = await byUserHandler({} as Parameters<typeof byUserHandler>[0]);
    const aggregate = await billingHandler({} as Parameters<typeof billingHandler>[0]);

    expect(response.usageItems.every(item => typeof item.user === 'string')).toBe(true);
    for (const kind of ['gross', 'discount', 'net'] as const) {
      for (const unit of ['Quantity', 'Amount'] as const) {
        const key = `${kind}${unit}` as const;
        const sum = (items: typeof response.usageItems) => items.reduce((total, item) => total + item[key], 0);
        expect(sum(response.usageItems)).toBeCloseTo(sum(aggregate.usageItems), 8);
      }
    }
    expect(attributionStress.usageItems.length).toBeGreaterThanOrEqual(100);
    expect(new Set(attributionStress.usageItems.map(item => item.unitType))).toEqual(new Set(['ai-credits', 'requests']));
  });

  it('serves from DB and sets X-Data-Source headers when decideSource returns db', async () => {
    setQuery({ scope: 'enterprise', githubEnt: 'ent-x', year: '2026', month: '6' });
    mockDecide.mockResolvedValueOnce({
      source: 'db',
      reason: 'covered by job #7 completed 2026-06-27T10:00:00.000Z',
      lastIngestAt: '2026-06-27T10:00:00.000Z',
      jobId: 7,
    });
    mockAggregate.mockResolvedValueOnce({
      timePeriod: { year: 2026, month: 6 },
      enterprise: 'ent-x',
      usageItems: [{
        product: 'copilot', sku: 'copilot_ai_credit', model: 'gpt-4o', unitType: 'credits',
        pricePerUnit: 0.01, grossQuantity: 100, grossAmount: 1, discountQuantity: 100,
        discountAmount: 1, netQuantity: 0, netAmount: 0,
      }],
    });

    const result = await billingHandler({} as any);

    expect(mockDecide).toHaveBeenCalledWith('ent-x', '2026-06-01', '2026-06-30');
    expect(mockAggregate).toHaveBeenCalled();
    // Critically: live $fetch must NOT have fired.
    expect(((globalThis as any).$fetch as any).mock.calls).toHaveLength(0);
    expect(result.usageItems).toHaveLength(1);
    expect(getHeader('X-Data-Source')).toBe('db');
    expect(getHeader('X-Data-Source-Synced-At')).toBe('2026-06-27T10:00:00.000Z');
    expect(getHeader('X-Data-Source-Reason')).toMatch(/job #7/);
  });

  it('forwards user/model filters into the aggregate call', async () => {
    setQuery({ scope: 'enterprise', githubEnt: 'ent-x', year: '2026', month: '6', user: 'alice', model: 'gpt-4o' });
    mockDecide.mockResolvedValueOnce({ source: 'db', reason: 'ok', lastIngestAt: null, jobId: 1 });
    mockAggregate.mockResolvedValueOnce({ timePeriod: {}, enterprise: 'ent-x', usageItems: [] });

    await billingHandler({} as any);

    const callArgs = mockAggregate.mock.calls[0]!;
    expect(callArgs[2]).toMatchObject({ user: 'alice', model: 'gpt-4o' });
  });

  it('falls through to live fetch when decideSource returns live', async () => {
    setQuery({ scope: 'enterprise', githubEnt: 'ent-x', year: '2026', month: '6' });
    mockDecide.mockResolvedValueOnce({
      source: 'live', reason: 'no completed ingest job covers window', lastIngestAt: null, jobId: null,
    });
    ((globalThis as any).$fetch as any).mockResolvedValueOnce({
      timePeriod: { year: 2026, month: 6 },
      enterprise: 'ent-x',
      usageItems: [],
    });

    const result = await billingHandler({} as any);

    expect(mockAggregate).not.toHaveBeenCalled();
    expect(((globalThis as any).$fetch as any).mock.calls).toHaveLength(1);
    expect(result.usageItems).toEqual([]);
    expect(getHeader('X-Data-Source')).toBe('live');
    expect(getHeader('X-Data-Source-Reason')).toMatch(/no completed/);
  });

  it('does not attempt DB branch on org-scoped calls', async () => {
    setConfig({ billingEnterprise: '', githubBillingToken: 'tok' });
    setQuery({ scope: 'organization', githubOrg: 'org-y', year: '2026', month: '6' });
    ((globalThis as any).$fetch as any).mockResolvedValueOnce({
      timePeriod: { year: 2026, month: 6 },
      organization: 'org-y',
      usageItems: [],
    });

    await billingHandler({} as any);

    expect(mockDecide).not.toHaveBeenCalled();
  });

  it('returns 409 range-requires-db when a since/until range is not covered by any ingest job', async () => {
    setQuery({
      scope: 'enterprise', githubEnt: 'ent-x',
      since: '2026-05-01', until: '2026-06-15',
    });
    mockDecide.mockResolvedValueOnce({
      source: 'live', reason: 'no completed ingest job covers window',
      lastIngestAt: null, jobId: null,
    });

    let caught: any = null;
    try { await billingHandler({} as any); } catch (e) { caught = e; }

    expect(caught).toBeTruthy();
    expect(caught.statusCode).toBe(409);
    expect(caught.data?.reason).toBe('range-requires-db');
    expect(caught.message).toMatch(/2026-05-01.*2026-06-15/);
    // Live GitHub API MUST NOT be attempted for custom ranges.
    expect(((globalThis as any).$fetch as any).mock.calls).toHaveLength(0);
  });

  it('serves a since/until range from DB when covered', async () => {
    setQuery({
      scope: 'enterprise', githubEnt: 'ent-x',
      since: '2026-05-01', until: '2026-06-15',
    });
    mockDecide.mockResolvedValueOnce({
      source: 'db', reason: 'covered by job #11', lastIngestAt: null, jobId: 11,
    });
    mockAggregate.mockResolvedValueOnce({
      timePeriod: {}, enterprise: 'ent-x', usageItems: [],
    });

    await billingHandler({} as any);

    expect(mockDecide).toHaveBeenCalledWith('ent-x', '2026-05-01', '2026-06-15');
    expect(mockAggregate).toHaveBeenCalled();
    expect(getHeader('X-Data-Source')).toBe('db');
  });

  it('rejects since/until on org-scoped calls with 409 range-requires-db', async () => {
    setConfig({ billingEnterprise: '', githubBillingToken: 'tok' });
    setQuery({
      scope: 'organization', githubOrg: 'org-y',
      since: '2026-05-01', until: '2026-06-15',
    });

    let caught: any = null;
    try { await billingHandler({} as any); } catch (e) { caught = e; }

    expect(caught).toBeTruthy();
    expect(caught.statusCode).toBe(409);
    expect(caught.data?.reason).toBe('range-requires-db');
    expect(mockDecide).not.toHaveBeenCalled();
    expect(((globalThis as any).$fetch as any).mock.calls).toHaveLength(0);
  });
});

describe('GET /api/billing-credits-by-user — DB-first branch', () => {
  it('serves the per-user aggregate from DB in a single query, no fan-out', async () => {
    setQuery({ scope: 'enterprise', githubEnt: 'ent-x', year: '2026', month: '6', logins: 'alice,bob,unknown' });
    mockDecide.mockResolvedValueOnce({ source: 'db', reason: 'covered', lastIngestAt: null, jobId: 9 });
    mockAggregateByUser.mockResolvedValueOnce({
      timePeriod: { year: 2026, month: 6 },
      enterprise: 'ent-x',
      usageItems: [
        { product: 'copilot', sku: 'copilot_ai_credit', model: 'gpt-4o', unitType: 'credits',
          pricePerUnit: 0.01, grossQuantity: 10, grossAmount: 0.1, discountQuantity: 10,
          discountAmount: 0.1, netQuantity: 0, netAmount: 0, user: 'alice' },
        { product: 'copilot', sku: 'copilot_ai_credit', model: 'gpt-4o', unitType: 'credits',
          pricePerUnit: 0.01, grossQuantity: 20, grossAmount: 0.2, discountQuantity: 20,
          discountAmount: 0.2, netQuantity: 0, netAmount: 0, user: 'bob' },
      ],
    });

    const result = await byUserHandler({} as any);

    expect(mockDecide).toHaveBeenCalledWith('ent-x', '2026-06-01', '2026-06-30');
    expect(mockAggregateByUser).toHaveBeenCalled();
    const args = mockAggregateByUser.mock.calls[0]!;
    expect(args[2]).toEqual(['alice', 'bob', 'unknown']);
    expect(((globalThis as any).$fetch as any).mock.calls).toHaveLength(0);
    expect(result.usageItems).toHaveLength(2);
    expect(result.missingStoredLogins).toEqual(['unknown']);
    expect(getHeader('X-Data-Source')).toBe('db');
  });

  it('falls through to fan-out when decideSource returns live', async () => {
    setQuery({ scope: 'enterprise', githubEnt: 'ent-x', year: '2026', month: '6', logins: 'alice' });
    mockDecide.mockResolvedValueOnce({ source: 'live', reason: 'not covered', lastIngestAt: null, jobId: null });
    ((globalThis as any).$fetch as any).mockResolvedValueOnce({
      timePeriod: { year: 2026, month: 6 }, enterprise: 'ent-x',
      usageItems: [{
        product: 'copilot', sku: 'copilot_ai_credit', model: 'gpt-4o', unitType: 'credits',
        pricePerUnit: 0.01, grossQuantity: 5, grossAmount: 0.05, discountQuantity: 5,
        discountAmount: 0.05, netQuantity: 0, netAmount: 0,
      }],
    });

    const result = await byUserHandler({} as any);

    expect(mockAggregateByUser).not.toHaveBeenCalled();
    expect(((globalThis as any).$fetch as any).mock.calls).toHaveLength(1);
    expect(result.usageItems[0]!.user).toBe('alice');
  });
});

describe('GET /api/billing-credits-top-users — DB-only top-N branch', () => {
  it.each([
    { year: '2026', month: '13' },
    { since: '2026-06-01' },
    { since: '2026-06-30', until: '2026-06-01' },
  ])('returns 400 for invalid billing windows: %j', async (window) => {
    setQuery({ scope: 'enterprise', githubEnt: 'ent-x', ...window });

    await expect(topUsersHandler({} as Parameters<typeof topUsersHandler>[0])).rejects.toMatchObject({ statusCode: 400 });
    expect(mockDecide).not.toHaveBeenCalled();
    expect(mockAggregateTopUsers).not.toHaveBeenCalled();
  });

  it('denies non-admins before consulting billing storage, without a per-user fallback', async () => {
    setQuery({ scope: 'enterprise', githubEnt: 'ent-x' });
    vi.mocked(requireUsageAdmin).mockRejectedValueOnce(Object.assign(new Error('Forbidden'), { statusCode: 403 }));

    await expect(topUsersHandler({} as Parameters<typeof topUsersHandler>[0])).rejects.toMatchObject({ statusCode: 403 });
    expect(mockDecide).not.toHaveBeenCalled();
    expect(mockAggregateTopUsers).not.toHaveBeenCalled();
    expect(mockAggregateByUser).not.toHaveBeenCalled();
    expect(globalThis.$fetch).not.toHaveBeenCalled();
  });

  it.each([
    { limit: '10', metric: 'auto', expectedLimit: 10, expectedMetric: 'auto' },
    { limit: '10000', metric: 'grossAmount', expectedLimit: 50, expectedMetric: 'grossAmount' },
    { limit: '-3', metric: 'credits', expectedLimit: 1, expectedMetric: 'credits' },
    { limit: 'not-a-number', metric: 'unsafe SQL', expectedLimit: 10, expectedMetric: 'netAmount' },
  ])('bounds ranking options and forwards the selected range: %j', async ({ limit, metric, expectedLimit, expectedMetric }) => {
    setConfig({ billingEnterprise: '', githubBillingToken: '' });
    setQuery({
      scope: 'enterprise', githubEnt: 'ent-x', since: '2026-06-02', until: '2026-06-14',
      limit, metric, model: 'model-a', sku: 'sku-a',
    });
    mockDecide.mockResolvedValueOnce({ source: 'db', reason: 'covered', lastIngestAt: null, jobId: 10 });
    mockAggregateTopUsers.mockResolvedValueOnce({ timePeriod: {}, enterprise: 'ent-x', users: [] });

    expect((await topUsersHandler({} as Parameters<typeof topUsersHandler>[0])).users).toEqual([]);
    expect(mockDecide).toHaveBeenCalledWith('ent-x', '2026-06-02', '2026-06-14');
    expect(mockAggregateTopUsers).toHaveBeenCalledWith('ent-x', {
      startDate: '2026-06-02', endDate: '2026-06-14', timePeriod: {},
    }, { limit: expectedLimit, metric: expectedMetric, model: 'model-a', sku: 'sku-a' });
    expect(globalThis.$fetch).not.toHaveBeenCalled();
  });

  it('rejects organization scope without a configured billing enterprise', async () => {
    setConfig({ billingEnterprise: '' });
    setQuery({ scope: 'organization', githubOrg: 'org-y' });

    await expect(topUsersHandler({} as Parameters<typeof topUsersHandler>[0])).rejects.toMatchObject({ statusCode: 409 });
    expect(mockDecide).not.toHaveBeenCalled();
    expect(mockAggregateTopUsers).not.toHaveBeenCalled();
  });

  it('serves global top users from DB without requiring logins', async () => {
    setQuery({ scope: 'enterprise', githubEnt: 'ent-x', year: '2026', month: '6', limit: '2' });
    mockDecide.mockResolvedValueOnce({ source: 'db', reason: 'covered', lastIngestAt: null, jobId: 10 });
    mockAggregateTopUsers.mockResolvedValueOnce({
      timePeriod: { year: 2026, month: 6 },
      enterprise: 'ent-x',
      users: [
        { user: 'zoe', credits: 70, grossAmount: 7, netAmount: 7, models: 2 },
        { user: 'alice', credits: 50, grossAmount: 5, netAmount: 5, models: 1 },
      ],
    });

    const result = await topUsersHandler({} as any);

    expect(mockDecide).toHaveBeenCalledWith('ent-x', '2026-06-01', '2026-06-30');
    expect(mockAggregateTopUsers).toHaveBeenCalledWith('ent-x', {
      startDate: '2026-06-01',
      endDate: '2026-06-30',
      timePeriod: { year: 2026, month: 6 },
    }, { limit: 2, metric: 'netAmount', model: undefined, sku: undefined });
    expect(result.users.map(u => u.user)).toEqual(['zoe', 'alice']);
    expect(getHeader('X-Data-Source')).toBe('db');
  });

  it('rejects top users when no DB ingest covers the requested window', async () => {
    setQuery({ scope: 'enterprise', githubEnt: 'ent-x', year: '2026', month: '6' });
    mockDecide.mockResolvedValueOnce({
      source: 'live', reason: 'no completed ingest job covers window', lastIngestAt: null, jobId: null,
    });

    let caught: any = null;
    try { await topUsersHandler({} as any); } catch (e) { caught = e; }

    expect(caught).toBeTruthy();
    expect(caught.statusCode).toBe(409);
    expect(caught.data?.reason).toBe('top-users-requires-db');
    expect(mockAggregateTopUsers).not.toHaveBeenCalled();
  });
});


describe('GET /api/billing-summary', () => {
  it('is disabled by default even for authenticated callers', async () => {
    setQuery({ year: '2026', month: '6', scope: 'enterprise', githubEnt: 'ent-x' });
    await expect(summaryHandler({} as Parameters<typeof summaryHandler>[0])).rejects.toMatchObject({ statusCode: 404 });
    expect(mockDecide).not.toHaveBeenCalled();
  });

  it('returns only monthly allowlisted totals and model aggregates, ignoring identity filters', async () => {
    setConfig({ billingEnterprise: 'ent-x', githubBillingToken: 'tok', public: { billingSummaryForAll: true } });
    setQuery({ year: '2026', month: '6', scope: 'enterprise', githubEnt: 'ent-x', user: 'private', day: '5', model: 'm1', since: '2026-06-05' });
    mockDecide.mockResolvedValue({ source: 'db' });
    mockAggregate.mockResolvedValue({ timePeriod: { year: 2026, month: 6 }, user: 'private', usageItems: [
      { model: 'm1', user: 'private', repositoryName: 'secret', netQuantity: 2, discountQuantity: 1, grossAmount: 4, netAmount: 3 },
      { model: 'm1', user: 'other', netQuantity: 1, discountQuantity: 0, grossAmount: 2, netAmount: 1 },
    ] });
    const response = await summaryHandler({ context: {} } as Parameters<typeof summaryHandler>[0]);
    expect(mockAggregate).toHaveBeenCalledWith('ent-x', expect.objectContaining({ startDate: '2026-06-01', endDate: '2026-06-30' }), {});
    expect(response).toEqual({ timePeriod: { year: 2026, month: 6 }, totals: { credits: 4, grossAmount: 6, netAmount: 4 }, models: [{ model: 'm1', credits: 4, grossAmount: 6, netAmount: 4 }] });
    expect(JSON.stringify(response)).not.toMatch(/private|other|secret|repository|user/i);
  });
  it('does not forward user, day, model or other narrowing filters to live GitHub', async () => {
    setConfig({ billingEnterprise: 'ent-x', githubBillingToken: 'tok', public: { billingSummaryForAll: true } });
    setQuery({ year: '2026', month: '6', scope: 'enterprise', githubEnt: 'ent-x', user: 'private', day: '5', model: 'm1', cost_center_id: 'secret' });
    mockDecide.mockResolvedValue({ source: 'live', reason: 'sensitive reason' });
    fetchMock.mockResolvedValue({ timePeriod: { year: 2026, month: 6 }, usageItems: [{ model: 'm1', user: 'private', repositoryName: 'secret', netQuantity: 2, discountQuantity: 1, grossAmount: 4, netAmount: 3 }] });
    const response = await summaryHandler({ context: {} } as Parameters<typeof summaryHandler>[0]);
    const url = new URL(fetchMock.mock.calls[0]![0]);
    expect([...url.searchParams.keys()].sort()).toEqual(['month', 'year']);
    expect(JSON.stringify(response)).not.toMatch(/private|secret|repository|user/i);
    expect(getHeader('X-Data-Source-Reason')).toBeUndefined();
    expect(getHeader('Cache-Control')).toBe('private, no-store');
  });

  it('rejects invalid months and sanitizes upstream errors', async () => {
    setConfig({ billingEnterprise: 'ent-x', githubBillingToken: 'tok', public: { billingSummaryForAll: true } });
    setQuery({ year: '2026', month: '13' });
    await expect(summaryHandler({ context: {} } as Parameters<typeof summaryHandler>[0])).rejects.toMatchObject({ statusCode: 400 });
    expect(mockDecide).not.toHaveBeenCalled();
    setQuery({ year: '2026', month: '6', scope: 'enterprise', githubEnt: 'ent-x' });
    mockDecide.mockResolvedValue({ source: 'live', reason: 'sensitive reason' });
    fetchMock.mockRejectedValue(Object.assign(new Error('private-user'), { data: { user: 'private-user' } }));
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await expect(summaryHandler({ context: {} } as Parameters<typeof summaryHandler>[0])).rejects.toMatchObject({ statusCode: 502, statusMessage: 'Billing summary unavailable' });
      expect(getHeader('X-Data-Source-Reason')).toBeUndefined();
    } finally { consoleError.mockRestore(); }
  });

  it.each([billingHandler, byUserHandler, topUsersHandler])('keeps admin endpoints gated when summary is enabled', async handler => {
    setConfig({ billingEnterprise: 'ent-x', githubBillingToken: 'tok', public: { billingSummaryForAll: true } });
    setQuery({ year: '2026', month: '6', scope: 'enterprise', githubEnt: 'ent-x', logins: 'private' });
    vi.mocked(requireUsageAdmin).mockRejectedValueOnce(Object.assign(new Error('Forbidden'), { statusCode: 403 }));
    await expect(handler({ context: {} } as Parameters<typeof handler>[0])).rejects.toMatchObject({ statusCode: 403 });
    expect(mockDecide).not.toHaveBeenCalled();
  });

});
