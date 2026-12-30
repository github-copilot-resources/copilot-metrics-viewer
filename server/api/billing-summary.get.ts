import { loadBillingCredits } from './billing-credits.get';
import { resolveWindow } from '../services/billing-credit-reader';

type Totals = { credits: number; grossAmount: number; netAmount: number };

export default defineEventHandler(async event => {
  const config = useRuntimeConfig(event);
  if (String(config.public?.billingSummaryForAll) !== 'true') {
    throw createError({ statusCode: 404, statusMessage: 'Not found' });
  }
  const query = getQuery(event);
  const now = new Date();
  const year = query.year === undefined ? now.getUTCFullYear() : Number(query.year);
  const month = query.month === undefined ? now.getUTCMonth() + 1 : Number(query.month);
  try {
    if (!Number.isInteger(year) || year < 100 || year > 9999 || !Number.isInteger(month)) throw new Error('Invalid month');
    resolveWindow({ year, month });
  } catch {
    throw createError({ statusCode: 400, statusMessage: 'Invalid billing month' });
  }
  const safeQuery = {
    year: String(year), month: String(month),
    scope: query.scope, githubOrg: query.githubOrg, githubEnt: query.githubEnt,
    isDataMocked: query.isDataMocked,
  };
  setResponseHeader(event, 'Cache-Control', 'private, no-store');
  let response;
  try {
    response = await loadBillingCredits(event, safeQuery);
  } catch {
    throw createError({ statusCode: 502, statusMessage: 'Billing summary unavailable' });
  } finally {
    removeResponseHeader(event, 'X-Data-Source-Reason');
    removeResponseHeader(event, 'X-Data-Source-Synced-At');
  }
  const totals: Totals = { credits: 0, grossAmount: 0, netAmount: 0 };
  const byModel = new Map<string, Totals>();
  const number = (value: number) => Number.isFinite(value) ? value : 0;
  for (const item of response.usageItems ?? []) {
    const model = item.model || 'Unknown';
    const row = byModel.get(model) ?? { credits: 0, grossAmount: 0, netAmount: 0 };
    const credits = number(item.netQuantity) + number(item.discountQuantity);
    const grossAmount = number(item.grossAmount);
    const netAmount = number(item.netAmount);
    for (const target of [totals, row]) {
      target.credits += credits;
      target.grossAmount += grossAmount;
      target.netAmount += netAmount;
    }
    byModel.set(model, row);
  }
  return {
    timePeriod: { year, month },
    totals,
    models: [...byModel].map(([model, values]) => ({ model, ...values })),
  };
});
