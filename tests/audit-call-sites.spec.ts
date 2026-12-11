// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { H3Event } from 'h3';
import { isUserAuthorized } from '../server/utils/authorization';
import { requireUsageAdmin } from '../server/utils/usage-admin';
import myUsageHandler from '../server/api/my-usage.get';
import userMetricsHandler from '../server/api/user-metrics';
import seatsHandler from '../server/api/seats';
import billingHandler from '../server/api/billing-credits.get';
import billingByUserHandler from '../server/api/billing-credits-by-user.get';
import { fetchLatestUserReport } from '../server/services/github-copilot-usage-api';


const state = vi.hoisted(() => {
  const data = {
    config: {} as Record<string, unknown>,
    session: null as unknown,
    query: {} as Record<string, string>,
    fetch: vi.fn(),
  };
  vi.stubGlobal('useRuntimeConfig', () => data.config);
  vi.stubGlobal('getUserSession', async () => data.session || null);
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler);
  vi.stubGlobal('createError', ({ statusCode, statusMessage }: { statusCode: number; statusMessage: string }) =>
    Object.assign(new Error(statusMessage), { statusCode }));
  vi.stubGlobal('getQuery', () => data.query);
  vi.stubGlobal('$fetch', data.fetch);
  const globals = globalThis as unknown as Record<string, unknown>;
  globals.setHeader = vi.fn();
  globals.setResponseHeader = vi.fn();
  globals.getAppBaseURL = () => '/';
  globals.sendRedirect = () => 'redirect';
  for (const provider of ['GitHub', 'Google', 'Auth0', 'Keycloak', 'Microsoft']) {
    globals[`defineOAuth${provider}EventHandler`] = (options: unknown) => options;
  }
  return data;
});

const { mockEmitAuditEvent, mockTeamGate } = vi.hoisted(() => ({
  mockEmitAuditEvent: vi.fn(),
  mockTeamGate: vi.fn(),
}));

vi.mock('../server/utils/team-membership', () => ({ requireTeamMembershipOrAdmin: mockTeamGate }));

vi.mock('../server/utils/audit', () => ({
  emitAuditEvent: mockEmitAuditEvent,
}));

vi.mock('#app/nuxt', () => ({
  useRuntimeConfig: () => state.config,
  defineNuxtPlugin: (handler: unknown) => handler,
}));

vi.mock('../server/services/github-copilot-usage-api', async () => ({
  fetchLatestUserReport: vi.fn(async () => ({
    user_totals: [],
    day_totals: [],
    report_start_day: '2026-06-01',
    report_end_day: '2026-06-28',
  })),
  fetchRawUserDayRecords: vi.fn(async () => []),
  aggregateUserDayRecords: vi.fn(() => []),
}));

vi.mock('../server/storage/user-day-metrics-storage', () => ({
  getUserDayMetricsByDateRange: vi.fn(async () => []),
}));
vi.mock('../server/storage/db', () => ({
  isDbConfigured: () => false,
}));
vi.mock('../server/storage/db-config', () => ({ isDbConfigured: () => false }));


const fetchMock = state.fetch;

function setConfig(config: Record<string, unknown>) {
  state.config = config;
}

function setSession(session: unknown) {
  state.session = session;
}

function setQuery(query: Record<string, string>) {
  state.query = query;
}

function makeEvent() {
  return { context: { headers: new Headers({ authorization: 'token test' }) } } as unknown as H3Event;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockTeamGate.mockResolvedValue(undefined);
  fetchMock.mockReset();
  setConfig({
    auditLogEnabled: 'true',
    authorizedUsers: 'alice',
    authorizedEmailDomains: '',
    usageAdmins: 'admin',
    public: { requireAuth: true, githubOrg: 'octodemo' },
  });
  setSession(null);
  setQuery({});
});

describe('audit call sites', () => {
  it('emits auth.login.denied for OAuth allowlist denials', () => {
    mockEmitAuditEvent.mockResolvedValue(undefined);
    const event = makeEvent();
    expect(isUserAuthorized(event, { login: 'bob', email: 'bob@example.com' })).toBe(false);
    expect(mockEmitAuditEvent).toHaveBeenCalledWith(
      'auth.login.denied',
      expect.objectContaining({
        action: 'login',
        outcome: 'deny',
        target: 'bob',
      }),
      event
    );
  });

  it('emits authz.admin.denied and authz.admin.granted from requireUsageAdmin', async () => {
    mockEmitAuditEvent.mockResolvedValue(undefined);
    setSession({ user: { login: 'bob' } });
    await expect(requireUsageAdmin(makeEvent())).rejects.toMatchObject({ statusCode: 403 });
    expect(mockEmitAuditEvent).toHaveBeenCalledWith(
      'authz.admin.denied',
      expect.objectContaining({ action: 'usage-admin', outcome: 'deny' }),
      expect.anything()
    );

    mockEmitAuditEvent.mockClear();
    setSession({ user: { login: 'admin' } });
    await expect(requireUsageAdmin(makeEvent())).resolves.toBeUndefined();
    expect(mockEmitAuditEvent).toHaveBeenCalledWith(
      'authz.admin.granted',
      expect.objectContaining({ action: 'usage-admin', outcome: 'allow' }),
      expect.anything()
    );
  });

  it('records denied attempts to access another user', async () => {
    mockEmitAuditEvent.mockResolvedValue(undefined);
    setSession({ user: { login: 'bob' } });
    setQuery({ scope: 'organization', githubOrg: 'octodemo', login: 'alice' });
    await expect(myUsageHandler(makeEvent())).rejects.toMatchObject({ statusCode: 403 });
    expect(mockEmitAuditEvent).toHaveBeenCalledWith('user_data.denied', expect.objectContaining({ outcome: 'deny', target: 'alice' }), expect.anything());
  });

  it('emits user_data.viewed for admin drill-down data access', async () => {
    mockEmitAuditEvent.mockResolvedValue(undefined);
    setSession({ user: { login: 'admin' } });
    setQuery({ scope: 'organization', githubOrg: 'octodemo', login: 'bob' });

    const result = await myUsageHandler(makeEvent());
    expect(result.viewingAsAdmin).toBe(true);
    expect(mockEmitAuditEvent).toHaveBeenCalledWith(
      'user_data.viewed',
      expect.objectContaining({
        action: 'view',
        outcome: 'allow',
        target: 'bob',
      }),
      expect.anything()
    );
  });

  it.each([
    ['user_metrics', userMetricsHandler],
    ['seats', seatsHandler],
  ])('audits successful and denied %s access', async (kind, handler) => {
    setQuery({ scope: 'organization', githubOrg: 'octodemo', isDataMocked: 'true' });
    const event = makeEvent();
    await handler(event);
    expect(mockEmitAuditEvent).toHaveBeenCalledWith(`${kind}.viewed`, expect.objectContaining({ outcome: 'allow', target: 'octodemo' }), event);
    mockEmitAuditEvent.mockClear();
    mockTeamGate.mockRejectedValueOnce(Object.assign(new Error('Forbidden'), { statusCode: 403 }));
    await expect(handler(event)).rejects.toMatchObject({ statusCode: 403 });
    expect(mockEmitAuditEvent).toHaveBeenCalledWith(`${kind}.denied`, expect.objectContaining({ outcome: 'deny', target: 'octodemo' }), event);
    expect(mockEmitAuditEvent).not.toHaveBeenCalledWith(`${kind}.viewed`, expect.anything(), event);
  });

  it.each([
    ['user_metrics', userMetricsHandler],
    ['seats', seatsHandler],
  ])('does not audit failed %s retrieval as viewed', async (kind, handler) => {
    setSession({ user: { login: 'admin' } });
    setQuery({ scope: 'organization', githubOrg: 'octodemo' });
    if (kind === 'user_metrics') vi.mocked(fetchLatestUserReport).mockRejectedValueOnce(new Error('unavailable'));
    else fetchMock.mockRejectedValueOnce(new Error('unavailable'));
    await expect(handler(makeEvent())).rejects.toBeDefined();
    expect(mockEmitAuditEvent).not.toHaveBeenCalledWith(`${kind}.viewed`, expect.anything(), expect.anything());
  });

  it.each([
    ['user_metrics', userMetricsHandler],
    ['seats', seatsHandler],
  ])('audits missing credentials for %s', async (kind, handler) => {
    setQuery({ scope: 'organization', githubOrg: 'octodemo' });
    const event = { context: { headers: new Headers() } } as unknown as Parameters<typeof seatsHandler>[0];
    await expect(handler(event)).rejects.toMatchObject({ statusCode: 401 });
    expect(mockEmitAuditEvent).toHaveBeenCalledWith(`${kind}.denied`, expect.objectContaining({ outcome: 'deny' }), event);
  });

  it.each([
    ['user_metrics', userMetricsHandler],
    ['seats', seatsHandler],
  ])('audits upstream authorization denials for %s', async (kind, handler) => {
    setSession({ user: { login: 'admin' } });
    setQuery({ scope: 'organization', githubOrg: 'octodemo' });
    const denied = Object.assign(new Error('upstream denied'), { statusCode: 403 });
    if (kind === 'user_metrics') vi.mocked(fetchLatestUserReport).mockRejectedValueOnce(denied);
    else fetchMock.mockRejectedValueOnce(denied);
    const event = makeEvent();
    await expect(handler(event)).rejects.toMatchObject({ statusCode: 403 });
    expect(mockEmitAuditEvent).toHaveBeenCalledWith(`${kind}.denied`, expect.objectContaining({ outcome: 'deny' }), event);
    expect(mockEmitAuditEvent).not.toHaveBeenCalledWith(`${kind}.viewed`, expect.anything(), event);
  });

  it.each([
    ['github', () => import('../server/routes/auth/github.get')],
    ['google', () => import('../server/routes/auth/google.get')],
    ['auth0', () => import('../server/routes/auth/auth0.get')],
    ['keycloak', () => import('../server/routes/auth/keycloak.get')],
    ['microsoft', () => import('../server/routes/auth/microsoft.get')],
  ])('audits %s OAuth errors without disclosing error details', async (provider, load) => {
    const handler = (await load()).default as unknown as { onError: (event: unknown, error: Error) => Promise<unknown> };
    const event = { ...makeEvent(), res: { status: 200, headers: new Headers() } };
    await handler.onError(event, new Error('secret OAuth code'));
    expect(event.res.status).toBe(302);
    expect(event.res.headers.get('location')).toBe('/');
    expect(mockEmitAuditEvent).toHaveBeenCalledWith('auth.login.error', { action: 'login', outcome: 'deny', detail: { provider } }, event);
  });

  it('does not mark failed admin drill-downs as viewed', async () => {
    setSession({ user: { login: 'admin' } });
    setQuery({ scope: 'organization', githubOrg: 'octodemo', login: 'bob' });
    vi.mocked(fetchLatestUserReport).mockRejectedValueOnce(new Error('upstream unavailable'));
    await expect(myUsageHandler(makeEvent())).rejects.toBeDefined();
    expect(mockEmitAuditEvent).not.toHaveBeenCalledWith('user_data.viewed', expect.anything(), expect.anything());
  });

  it.each([
    ['billing.viewed', billingHandler],
    ['billing.per_user.viewed', billingByUserHandler],
  ])('records %s only on successful retrieval', async (name, handler) => {
    setSession({ user: { login: 'admin' } });
    setQuery({ scope: 'organization', githubOrg: 'octodemo', logins: 'alice' });
    await expect(handler(makeEvent())).rejects.toBeDefined();
    expect(mockEmitAuditEvent).not.toHaveBeenCalledWith(name, expect.anything(), expect.anything());
    setConfig({ githubBillingToken: 'synthetic', public: { requireAuth: true }, usageAdmins: 'admin' });
    fetchMock.mockResolvedValue({ timePeriod: { year: 2026, month: 6 }, usageItems: [] });
    await handler(makeEvent());
    expect(mockEmitAuditEvent).toHaveBeenCalledWith(name, expect.objectContaining({ outcome: 'allow' }), expect.anything());
  });

});
