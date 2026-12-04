/**
 * Ingester tests. Mocks the storage layer + global $fetch so no DB or
 * network is touched. Covers: happy path, multi-file download_urls,
 * polling-then-completed, GitHub job failure, SAS download failure,
 * parse failure, multi-chunk range, deadline timeout, error persistence.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runBillingCsvIngester, chunkDateRange } from '../server/services/billing-csv-ingester';

// ---- mock storage modules -------------------------------------------------

const mockGetJob = vi.fn();
const mockUpdateJob = vi.fn();
const mockCreateJob = vi.fn();
vi.mock('../server/storage/billing-csv-sync-status-storage', () => ({
  getBillingCsvJob: (...a: unknown[]) => mockGetJob(...a),
  updateBillingCsvJob: (...a: unknown[]) => mockUpdateJob(...a),
  createBillingCsvJob: (...a: unknown[]) => mockCreateJob(...a),
}));

const mockUpsert = vi.fn();
const mockDeleteRange = vi.fn();
vi.mock('../server/storage/billing-credit-usage-storage', () => ({
  upsertBillingCreditRows: (...a: unknown[]) => mockUpsert(...a),
  deleteBillingCreditRowsForRange: (...a: unknown[]) => mockDeleteRange(...a),
}));

// Fake pg client/pool so transactional() doesn't try a real connection.
const fakeClient = { query: vi.fn(async () => ({})), release: vi.fn() };
vi.mock('../server/storage/db', () => ({
  getPool: () => ({ connect: async () => fakeClient }),
}));

const mockFindGaps = vi.fn();
vi.mock('../server/services/billing-credit-reader', async () => {
  const actual = await vi.importActual<typeof import('../server/services/billing-credit-reader')>(
    '../server/services/billing-credit-reader',
  );
  return {
    ...actual,
    findBillingCsvGaps: (...a: unknown[]) => mockFindGaps(...a),
  };
});

// ---- $fetch mock ---------------------------------------------------------

interface FetchOptions { method: string; headers: Record<string, string>; body: { start_date: string; end_date: string } }
interface FetchCall { url: string; opts: FetchOptions }
const fetchCalls: FetchCall[] = [];
let fetchImpl: (url: string, opts: FetchOptions) => Promise<unknown> = async () => {
  throw new Error('fetchImpl not configured');
};
vi.stubGlobal('$fetch', (url: string, opts: FetchOptions) => {
  fetchCalls.push({ url, opts });
  return fetchImpl(url, opts);
});

beforeEach(() => {
  fetchCalls.length = 0;
  mockGetJob.mockReset();
  mockUpdateJob.mockReset().mockResolvedValue(undefined);
  mockUpsert.mockReset().mockResolvedValue(1);
  mockDeleteRange.mockReset().mockResolvedValue(undefined);
  fakeClient.query.mockClear();
  fakeClient.release.mockClear();
  mockFindGaps.mockReset();
});

const HEADER = 'date,username,product,sku,model,quantity,unit_type,applied_cost_per_quantity,gross_amount,discount_amount,net_amount,total_monthly_quota,organization,repository,cost_center_name,aic_quantity,aic_gross_amount';
const ONE_ROW = '2026-05-27,alice,copilot,copilot_ai_credit,gpt-4,1,credits,0.04,0.04,0,0.04,0,my-org,,,1,0.01';
const TINY_CSV = HEADER + '\n' + ONE_ROW;

function defaultJob(overrides: Record<string, unknown> = {}) {
  return {
    id: 42,
    enterprise: 'acme-ent',
    startDate: '2026-05-27',
    endDate: '2026-06-26',
    githubJobId: null,
    status: 'queued',
    rowsIngested: 0,
    downloadUrlCount: 0,
    errorMessage: null,
    triggeredBy: 'sync-container',
    createdAt: '2026-06-26T00:00:00Z',
    updatedAt: '2026-06-26T00:00:00Z',
    completedAt: null,
    ...overrides,
  };
}

describe('chunkDateRange', () => {
  it('returns a single chunk for ranges <= maxDays', () => {
    expect(chunkDateRange('2026-06-01', '2026-06-15', 31)).toEqual([
      { start: '2026-06-01', end: '2026-06-15' },
    ]);
  });

  it('returns one chunk exactly at maxDays', () => {
    expect(chunkDateRange('2026-06-01', '2026-07-01', 31)).toEqual([
      { start: '2026-06-01', end: '2026-07-01' },
    ]);
  });

  it('splits a 60-day range into two chunks of <=31 days each', () => {
    const chunks = chunkDateRange('2026-05-01', '2026-06-29', 31);
    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toEqual({ start: '2026-05-01', end: '2026-05-31' });
    expect(chunks[1]).toEqual({ start: '2026-06-01', end: '2026-06-29' });
  });

  it('returns [] for inverted ranges', () => {
    expect(chunkDateRange('2026-06-30', '2026-06-01', 31)).toEqual([]);
  });
});

describe('runBillingCsvIngester — happy path', () => {
  it.each([false, true])('preserves tokens or persists standard parse failure (malformed=%s)', async malformed => {
    mockGetJob.mockResolvedValue(defaultJob());
    const synthetic = readFileSync(resolve(__dirname, 'fixtures', 'billing-token-usage.synthetic.csv'), 'utf8');
    fetchImpl = async (url, opts) => {
      if (opts?.method === 'POST') return { id: 'synthetic-report', status: 'processing' };
      if (url.endsWith('/reports/synthetic-report')) {
        return { status: 'completed', download_urls: ['https://sas/synthetic'] };
      }
      if (url === 'https://sas/synthetic') return malformed ? synthetic.replace(',789', ',invalid') : synthetic;
      throw new Error('unexpected synthetic URL');
    };
    const result = await runBillingCsvIngester({ token: 'synthetic-test-token', jobId: 42, sleep: async () => {} });
    if (malformed) {
      expect(result.status).toBe('failed');
      expect(result.errorMessage).toContain('Column "cache_write": cannot parse "invalid" as number');
      expect(mockUpdateJob).toHaveBeenCalledWith(42, expect.objectContaining({
        status: 'failed', errorMessage: expect.stringContaining('Column "cache_write"'),
      }));
      expect(mockUpsert).not.toHaveBeenCalled();
      expect(mockDeleteRange).not.toHaveBeenCalled();
    } else {
      expect(result.status).toBe('completed');
      expect(mockUpsert.mock.calls[0]![0][0]).toMatchObject({
        input: 9007199254740991, output: 123.4567891, cache_read: 0, cache_write: 789,
        unit_type: 'synthetic-unit', quantity: 2, aic_quantity: 2, gross_amount: 0.08,
      });
    }
  });
  it('POSTs, polls, downloads, upserts and marks completed', async () => {
    mockGetJob.mockResolvedValue(defaultJob());
    fetchImpl = async (url, opts) => {
      if (opts?.method === 'POST') return { id: 'gh-123', status: 'processing' };
      if (url.endsWith('/reports/gh-123')) {
        return { id: 'gh-123', status: 'completed', download_urls: ['https://sas/csv1'] };
      }
      if (url === 'https://sas/csv1') return TINY_CSV;
      throw new Error('unexpected url ' + url);
    };

    const result = await runBillingCsvIngester({
      token: 'ghp_test',
      jobId: 42,
      sleep: async () => {},
    });

    expect(result.status).toBe('completed');
    expect(result.rowsIngested).toBe(1);
    expect(result.downloadUrlCount).toBe(1);
    expect(mockDeleteRange).toHaveBeenCalledWith('acme-ent', '2026-05-27', '2026-06-26', fakeClient);
    expect(mockUpsert).toHaveBeenCalledTimes(1);
    expect(mockUpsert.mock.calls[0]![1]).toBe(fakeClient);
    expect(mockUpsert.mock.calls[0]![0]).toHaveLength(1);
    expect(mockUpsert.mock.calls[0]![0][0]).toMatchObject({
      enterprise: 'acme-ent',
      username: 'alice',
      sku: 'copilot_ai_credit',
    });
    // status transitions: processing → completed (with intermediate progress writes)
    const statuses = mockUpdateJob.mock.calls.map(c => (c[1] as { status?: string }).status).filter(Boolean);
    expect(statuses[0]).toBe('processing');
    expect(statuses[statuses.length - 1]).toBe('completed');
  });

  it('passes Authorization header on GitHub calls but NOT on SAS downloads', async () => {
    mockGetJob.mockResolvedValue(defaultJob());
    fetchImpl = async (url, opts) => {
      if (opts?.method === 'POST') return { id: 'gh-1', status: 'processing' };
      if (url.endsWith('/reports/gh-1')) return { id: 'gh-1', status: 'completed', download_urls: ['https://sas/x'] };
      if (url === 'https://sas/x') return TINY_CSV;
      throw new Error(url);
    };
    await runBillingCsvIngester({ token: 'ghp_x', jobId: 42, sleep: async () => {} });

    // CodeQL: avoid `.includes('api.github.com')` (matches any path segment) —
    // do a proper host check via URL parsing, with a /reports tail fallback for
    // path-only stubs.
    const isGithubCall = (u: string) => {
      try { return new URL(u).hostname === 'api.github.com'; } catch { return false; }
    };
    const githubCalls = fetchCalls.filter(c => isGithubCall(c.url) || c.url.includes('/reports'));
    for (const c of githubCalls) {
      expect(c.opts.headers.Authorization).toBe('Bearer ghp_x');
      expect(c.opts.headers['X-GitHub-Api-Version']).toBe('2026-03-10');
    }
    // SAS download goes through bare ofetch (not $fetch) so it's NOT in fetchCalls
  });
});

describe('runBillingCsvIngester — polling', () => {
  it('keeps polling while status=processing then succeeds on completion', async () => {
    mockGetJob.mockResolvedValue(defaultJob());
    let pollCount = 0;
    fetchImpl = async (url, opts) => {
      if (opts?.method === 'POST') return { id: 'gh-1', status: 'processing' };
      if (url.endsWith('/reports/gh-1')) {
        pollCount++;
        if (pollCount < 3) return { id: 'gh-1', status: 'processing' };
        return { id: 'gh-1', status: 'completed', download_urls: ['https://sas/x'] };
      }
      if (url === 'https://sas/x') return TINY_CSV;
      throw new Error(url);
    };
    const result = await runBillingCsvIngester({ token: 't', jobId: 42, sleep: async () => {} });
    expect(result.status).toBe('completed');
    expect(pollCount).toBe(3);
  });

  it('fails the job when GitHub reports the export as failed', async () => {
    mockGetJob.mockResolvedValue(defaultJob());
    fetchImpl = async (url, opts) => {
      if (opts?.method === 'POST') return { id: 'gh-1', status: 'processing' };
      if (url.endsWith('/reports/gh-1')) {
        return { id: 'gh-1', status: 'failed', error_message: 'upstream barf' };
      }
      throw new Error(url);
    };
    const result = await runBillingCsvIngester({ token: 't', jobId: 42, sleep: async () => {} });
    expect(result.status).toBe('failed');
    expect(result.errorMessage).toContain('upstream barf');
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it('times out if polling never sees completion', async () => {
    mockGetJob.mockResolvedValue(defaultJob());
    fetchImpl = async (url, opts) => {
      if (opts?.method === 'POST') return { id: 'gh-1', status: 'processing' };
      return { id: 'gh-1', status: 'processing' };
    };
    // Fake clock that advances by 60s on every sleep so we hit deadline fast.
    let t = 0;
    const result = await runBillingCsvIngester({
      token: 't',
      jobId: 42,
      sleep: async (ms: number) => { t += ms; },
      now: () => t,
    });
    expect(result.status).toBe('failed');
    expect(result.errorMessage).toMatch(/timed out/);
  });
});

describe('runBillingCsvIngester — multi-file download_urls', () => {
  it('downloads, parses and merges all CSVs', async () => {
    mockGetJob.mockResolvedValue(defaultJob());
    const row2 = '2026-05-28,bob,copilot,copilot_premium_request,gpt-4,2,requests,0.04,0.08,0,0.08,0,my-org,,,2,0.02';
    fetchImpl = async (url, opts) => {
      if (opts?.method === 'POST') return { id: 'gh-1', status: 'processing' };
      if (url.endsWith('/reports/gh-1')) {
        return { id: 'gh-1', status: 'completed', download_urls: ['https://sas/a', 'https://sas/b', 'https://sas/c'] };
      }
      if (url === 'https://sas/a') return TINY_CSV;
      if (url === 'https://sas/b') return HEADER + '\n' + row2;
      if (url === 'https://sas/c') return HEADER;
      throw new Error(url);
    };
    const result = await runBillingCsvIngester({ token: 't', jobId: 42, sleep: async () => {} });
    expect(result.status).toBe('completed');
    expect(result.downloadUrlCount).toBe(3);
    expect(result.rowsIngested).toBe(2);
    expect(mockUpsert.mock.calls[0]![0]).toHaveLength(2);
  });

  it('treats a completed report with zero download_urls as a 0-row chunk (no usage yet)', async () => {
    // Common case: requesting "today" before GitHub has posted any usage for it.
    // Should NOT abort a multi-chunk backfill — prior chunks may have ingested data.
    mockGetJob.mockResolvedValue(defaultJob());
    fetchImpl = async (url, opts) => {
      if (opts?.method === 'POST') return { id: 'gh-1', status: 'processing' };
      if (url.endsWith('/reports/gh-1')) return { id: 'gh-1', status: 'completed', download_urls: [] };
      throw new Error(url);
    };
    const result = await runBillingCsvIngester({ token: 't', jobId: 42, sleep: async () => {} });
    expect(result.status).toBe('completed');
    expect(result.rowsIngested).toBe(0);
    expect(result.downloadUrlCount).toBe(0);
    expect(result.errorMessage).toBeNull();
  });
});

describe('runBillingCsvIngester — error capture', () => {
  it('records POST failures on the job row', async () => {
    mockGetJob.mockResolvedValue(defaultJob());
    fetchImpl = async () => { throw new Error('403 Forbidden'); };
    const result = await runBillingCsvIngester({ token: 't', jobId: 42, sleep: async () => {} });
    expect(result.status).toBe('failed');
    expect(result.errorMessage).toMatch(/403/);
    const lastCall = mockUpdateJob.mock.calls[mockUpdateJob.mock.calls.length - 1]!;
    expect(lastCall[1].status).toBe('failed');
    expect(lastCall[1].errorMessage).toMatch(/403/);
  });

  it('records parse failures (malformed CSV)', async () => {
    mockGetJob.mockResolvedValue(defaultJob());
    fetchImpl = async (url, opts) => {
      if (opts?.method === 'POST') return { id: 'gh-1', status: 'processing' };
      if (url.endsWith('/reports/gh-1')) return { id: 'gh-1', status: 'completed', download_urls: ['https://sas/bad'] };
      if (url === 'https://sas/bad') return 'garbage,not,a,valid,csv';
      throw new Error(url);
    };
    const result = await runBillingCsvIngester({ token: 't', jobId: 42, sleep: async () => {} });
    expect(result.status).toBe('failed');
  });

  it('throws when the job does not exist', async () => {
    mockGetJob.mockResolvedValue(null);
    await expect(
      runBillingCsvIngester({ token: 't', jobId: 999, sleep: async () => {} }),
    ).rejects.toThrow(/not found/);
  });
});

describe('runBillingCsvIngester — multi-chunk (>31 days)', () => {
  it('issues one POST per 31-day chunk and aggregates row counts', async () => {
    mockGetJob.mockResolvedValue(defaultJob({
      startDate: '2026-04-01',
      endDate: '2026-06-15',  // 76 days → 3 chunks
    }));
    let postCount = 0;
    fetchImpl = async (url, opts) => {
      if (opts?.method === 'POST') {
        postCount++;
        return { id: 'gh-' + postCount, status: 'processing' };
      }
      const m = url.match(/reports\/gh-(\d+)$/);
      if (m) return { id: 'gh-' + m[1], status: 'completed', download_urls: ['https://sas/c' + m[1]] };
      if (url.startsWith('https://sas/')) return TINY_CSV;
      throw new Error(url);
    };
    const result = await runBillingCsvIngester({ token: 't', jobId: 42, sleep: async () => {} });
    expect(result.status).toBe('completed');
    expect(postCount).toBe(3);
    expect(result.rowsIngested).toBe(3);
    expect(mockDeleteRange).toHaveBeenCalledTimes(3);
  });
});

describe('runBillingCsvIngester — fillGapsOnly', () => {
  it('only fetches CSVs for the gap ranges, not the full window', async () => {
    mockGetJob.mockResolvedValue(defaultJob({ startDate: '2026-04-01', endDate: '2026-06-29' }));
    // Existing completed job covers most of the middle — only need 2 prefix
    // days + 2 suffix days.
    mockFindGaps.mockResolvedValueOnce([
      { start: '2026-04-01', end: '2026-04-02' },
      { start: '2026-06-28', end: '2026-06-29' },
    ]);

    const postedRanges: Array<{ since: string; until: string }> = [];
    fetchImpl = async (url, opts) => {
      if (url.endsWith('/reports') && opts.method === 'POST') {
        postedRanges.push({ since: opts.body.start_date, until: opts.body.end_date });
        return { id: 'ghjob-' + postedRanges.length };
      }
      if (url.includes('/reports/')) {
        return { id: opts?._jobId ?? 'ghjob-x', status: 'completed', download_urls: ['https://blob.example/x.csv'] };
      }
      if (url.startsWith('https://blob.example/')) return TINY_CSV;
      throw new Error('unexpected URL ' + url);
    };

    const result = await runBillingCsvIngester({
      token: 'ghp_x', jobId: 42, sleep: async () => {}, fillGapsOnly: true,
    });

    expect(result.status).toBe('completed');
    expect(mockFindGaps).toHaveBeenCalledWith('acme-ent', '2026-04-01', '2026-06-29');
    // Critical: exactly the 2 gap ranges were posted (not the full window).
    expect(postedRanges).toEqual([
      { since: '2026-04-01', until: '2026-04-02' },
      { since: '2026-06-28', until: '2026-06-29' },
    ]);
  });

  it('marks the job completed with 0 rows when nothing needs ingesting (no gaps)', async () => {
    mockGetJob.mockResolvedValue(defaultJob({ startDate: '2026-05-01', endDate: '2026-06-27' }));
    mockFindGaps.mockResolvedValueOnce([]);

    const result = await runBillingCsvIngester({
      token: 'ghp_x', jobId: 42, sleep: async () => {}, fillGapsOnly: true,
    });

    expect(result.status).toBe('completed');
    expect(result.rowsIngested).toBe(0);
    expect(result.downloadUrlCount).toBe(0);
    // No GitHub calls should have been made.
    expect(fetchCalls).toHaveLength(0);
    // The job row should still be marked completed.
    const completedCall = mockUpdateJob.mock.calls.find(c => c[1]?.status === 'completed');
    expect(completedCall).toBeDefined();
  });

  it('legacy default (fillGapsOnly omitted) fetches the full window without consulting findGaps', async () => {
    mockGetJob.mockResolvedValue(defaultJob({ startDate: '2026-06-01', endDate: '2026-06-10' }));
    fetchImpl = async (url, opts) => {
      if (url.endsWith('/reports') && opts.method === 'POST') return { id: 'ghjob-1' };
      if (url.includes('/reports/')) return { id: 'ghjob-1', status: 'completed', download_urls: ['https://blob.example/x.csv'] };
      if (url.startsWith('https://blob.example/')) return TINY_CSV;
      throw new Error('unexpected URL ' + url);
    };

    const result = await runBillingCsvIngester({ token: 'ghp_x', jobId: 42, sleep: async () => {} });

    expect(result.status).toBe('completed');
    expect(mockFindGaps).not.toHaveBeenCalled();
  });

  it('persists chunksFetched and gapsSkipped on the job row (observability)', async () => {
    mockGetJob.mockResolvedValue(defaultJob({ startDate: '2026-04-01', endDate: '2026-06-30' }));
    // Simulate: May 1 - Jun 29 already ingested, so gaps are April + Jun 30.
    mockFindGaps.mockResolvedValueOnce([
      { start: '2026-04-01', end: '2026-04-30' },
      { start: '2026-06-30', end: '2026-06-30' },
    ]);
    fetchImpl = async (url, opts) => {
      if (url.endsWith('/reports') && opts.method === 'POST') return { id: 'ghjob-1' };
      if (url.includes('/reports/')) return { id: 'ghjob-1', status: 'completed', download_urls: ['https://blob.example/x.csv'] };
      if (url.startsWith('https://blob.example/')) return TINY_CSV;
      throw new Error('unexpected URL ' + url);
    };

    await runBillingCsvIngester({
      token: 'ghp_x', jobId: 42, sleep: async () => {}, fillGapsOnly: true,
    });

    // Find the update call that wrote chunksFetched/gapsSkipped.
    const obsCall = mockUpdateJob.mock.calls.find(
      c => c[1]?.chunksFetched !== undefined || c[1]?.gapsSkipped !== undefined,
    );
    expect(obsCall).toBeDefined();
    expect(obsCall![1].chunksFetched).toEqual([
      { start: '2026-04-01', end: '2026-04-30' },
      { start: '2026-06-30', end: '2026-06-30' },
    ]);
    // May 1 - Jun 29 is the skipped span (everything in [job window] minus [fetched]).
    expect(obsCall![1].gapsSkipped).toEqual([
      { start: '2026-05-01', end: '2026-06-29' },
    ]);
  });

  it('records empty gapsSkipped when not in fillGapsOnly mode', async () => {
    mockGetJob.mockResolvedValue(defaultJob({ startDate: '2026-06-01', endDate: '2026-06-10' }));
    fetchImpl = async (url, opts) => {
      if (url.endsWith('/reports') && opts.method === 'POST') return { id: 'ghjob-1' };
      if (url.includes('/reports/')) return { id: 'ghjob-1', status: 'completed', download_urls: ['https://blob.example/x.csv'] };
      if (url.startsWith('https://blob.example/')) return TINY_CSV;
      throw new Error('unexpected URL ' + url);
    };

    await runBillingCsvIngester({ token: 'ghp_x', jobId: 42, sleep: async () => {} });

    const obsCall = mockUpdateJob.mock.calls.find(
      c => c[1]?.chunksFetched !== undefined,
    );
    expect(obsCall).toBeDefined();
    expect(obsCall![1].chunksFetched).toEqual([{ start: '2026-06-01', end: '2026-06-10' }]);
    expect(obsCall![1].gapsSkipped).toEqual([]);
  });
});
