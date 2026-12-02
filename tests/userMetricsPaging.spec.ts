import { describe, expect, it, vi } from 'vitest';
import { fetchRemainingUserPages } from '../app/utils/userMetricsPaging';

const headers = (pages?: string) => ({ get: (n: string) => (n === 'X-User-Metrics-Total-Pages' ? pages ?? null : null) });

describe('fetchRemainingUserPages', () => {
  it('fetches pages 2..N sequentially, keeping the caller query', async () => {
    const fetchPage = vi.fn(async (q: Record<string, unknown>) => [`row-${q.page}`]);
    const rest = await fetchRemainingUserPages(headers('4'), { scope: 'enterprise', since: '2026-01-01' }, fetchPage);
    expect(rest).toEqual(['row-2', 'row-3', 'row-4']);
    expect(fetchPage).toHaveBeenNthCalledWith(1, { scope: 'enterprise', since: '2026-01-01', page: '2', pageSize: '500' });
  });

  it.each([undefined, '1', '0', 'abc'])('makes no extra requests for total pages %s', async pages => {
    const fetchPage = vi.fn(async () => ['x']);
    expect(await fetchRemainingUserPages(headers(pages), {}, fetchPage)).toEqual([]);
    expect(fetchPage).not.toHaveBeenCalled();
  });

  it('caps runaway page counts', async () => {
    const fetchPage = vi.fn(async () => []);
    await fetchRemainingUserPages(headers('999999'), {}, fetchPage);
    expect(fetchPage).toHaveBeenCalledTimes(199);
  });
});
