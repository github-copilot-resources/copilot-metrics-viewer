// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { H3Event } from 'h3';
import type { RequestEvent } from 'nuxt/server';
import { emitAuditEvent } from '../server/utils/audit';

const state = vi.hoisted(() => {
  const state = { config: {} as Record<string, unknown>, session: null as unknown };
  const getSession = vi.fn(async () => state.session);
  vi.stubGlobal('useRuntimeConfig', () => state.config);
  vi.stubGlobal('getUserSession', getSession);
  vi.stubGlobal('getRequestHeader', (event: { _headers?: Record<string, string> }, name: string) => {
    const headers = event?._headers ?? {};
    return headers[name.toLowerCase()];
  });
  return { getSession, state };
});

vi.mock('#app/nuxt', () => ({
  useRuntimeConfig: () => state.state.config,
  defineNuxtPlugin: (h: unknown) => h,
}));

function setConfig(config: Record<string, unknown>) {
  state.state.config = config;
}

function setSession(session: unknown) {
  state.state.session = session;
}

function makeEvent(headers: Record<string, string> = {}) {
  return {
    _headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
    node: { req: { socket: { remoteAddress: '10.0.0.1' } } },
    context: {},
  } as unknown as H3Event;
}

describe('emitAuditEvent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setConfig({ auditLogEnabled: 'false' });
    setSession(null);
  });

  it('no-ops when audit logging is disabled', async () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});

    await emitAuditEvent('auth.login.success', {
      action: 'login',
      outcome: 'allow',
    }, makeEvent());

    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('enables logging when runtime config parses the environment as boolean true', async () => {
    setConfig({ auditLogEnabled: true });
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await emitAuditEvent('test', { action: 'test', outcome: 'allow' }, makeEvent());
    expect(spy).toHaveBeenCalledOnce();
    spy.mockRestore();
  });

  it('emits single-line JSON with expected fields when enabled', async () => {
    setConfig({ auditLogEnabled: 'true' });
    setSession({ user: { login: 'alice', email: 'alice@example.com' } });
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});

    await emitAuditEvent('billing.viewed', {
      action: 'view',
      outcome: 'allow',
      target: 'octodemo',
      detail: { scope: 'organization', count: 3 },
    }, makeEvent({
      'x-forwarded-for': '203.0.113.10, 10.0.0.2',
      'user-agent': 'vitest',
      'x-request-id': 'req-123',
    }));

    expect(spy).toHaveBeenCalledOnce();
    const parsed = JSON.parse(spy.mock.calls[0]![0] as string);
    expect(parsed).toMatchObject({
      audit: true,
      event: 'billing.viewed',
      action: 'view',
      outcome: 'allow',
      actor: 'alice',
      sourceIp: '10.0.0.1',
      userAgent: 'vitest',
      requestId: 'req-123',
      target: 'octodemo',
      detail: { scope: 'organization', count: 3 },
    });
    expect(new Date(parsed.timestamp).toISOString()).toBe(parsed.timestamp);
    spy.mockRestore();
  });

  it('escapes untrusted newlines and survives session lookup failure', async () => {
    setConfig({ auditLogEnabled: 'true' });
    state.getSession.mockRejectedValueOnce(new Error('unavailable'));
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await emitAuditEvent('test', { action: 'view', outcome: 'deny', target: 'alice\nforged', detail: { value: 'x\ny' } }, makeEvent({ 'user-agent': 'agent\nforged' }));
    const line = spy.mock.calls[0]![0] as string;
    expect(line).not.toContain('\n');
    expect(JSON.parse(line)).toMatchObject({ actor: 'anonymous', target: 'alice\nforged', userAgent: 'agent\nforged', detail: { value: 'x\ny' } });
    spy.mockRestore();
  });

  it('reads audit headers from portable OAuth request events', async () => {
    setConfig({ auditLogEnabled: 'true' });
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const event: RequestEvent = {
        req: new Request('http://localhost/auth/github', {
          headers: { 'user-agent': 'oauth-test', 'x-request-id': 'oauth-request' },
        }),
        url: new URL('http://localhost/auth/github'),
        res: { headers: new Headers() },
        context: {},
      };
      await emitAuditEvent('auth.login.success', { action: 'login', outcome: 'allow' }, event);
      expect(JSON.parse(spy.mock.calls[0]![0] as string)).toMatchObject({
        userAgent: 'oauth-test', requestId: 'oauth-request',
      });
    } finally { spy.mockRestore(); }
  });

  it('redacts sensitive detail fields', async () => {
    setConfig({ auditLogEnabled: 'true' });
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});

    await emitAuditEvent('admin.sync.triggered', {
      action: 'sync',
      outcome: 'allow',
      detail: {
        token: 'ghp_secret',
        clientSecret: 'secret',
        password: 'pw',
        cookieValue: 'cookie',
        safe: 'kept',
        nested: [{ authorization: 'Bearer sensitive', apiKey: 'key', safe: 'ok' }],
      },
    }, makeEvent({ authorization: 'token test' }));

    const parsed = JSON.parse(spy.mock.calls[0]![0] as string);
    expect(parsed.actor).toBe('token-mode');
    expect(parsed.detail).toEqual({
      token: '[redacted]',
      clientSecret: '[redacted]',
      password: '[redacted]',
      cookieValue: '[redacted]',
      safe: 'kept',
      nested: [{ authorization: '[redacted]', apiKey: '[redacted]', safe: 'ok' }],
    });
    spy.mockRestore();
  });
});
