export const USER_METRICS_PAGE_SIZE = 500;
const TOTAL_PAGES_HEADER = 'X-User-Metrics-Total-Pages';
export const USER_METRICS_MAX_PAGES = 200;

type PageFetcher<T> = (query: Record<string, unknown>) => Promise<T[]>;

/**
 * /api/user-metrics returns at most one bounded page of users per request.
 * The first page is already loaded; fetch the rest sequentially so the server
 * never builds the whole user list for a single response.
 */
export async function fetchRemainingUserPages<T>(
  firstPageHeaders: Pick<Headers, 'get'>,
  baseQuery: Record<string, unknown>,
  fetchPage: PageFetcher<T>,
): Promise<T[]> {
  const parsed = Number.parseInt(firstPageHeaders.get(TOTAL_PAGES_HEADER) ?? '1', 10);
  const totalPages = Number.isFinite(parsed) ? Math.min(Math.max(parsed, 1), USER_METRICS_MAX_PAGES) : 1;
  const rest: T[] = [];
  for (let page = 2; page <= totalPages; page++) {
    rest.push(...await fetchPage({ ...baseQuery, page: String(page), pageSize: String(USER_METRICS_PAGE_SIZE) }));
  }
  return rest;
}
