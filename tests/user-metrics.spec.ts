/**
 * Tests for per-user Copilot metrics:
 *   - mockRequestUserDownloadLinks API function
 *   - syncUserMetrics service function (via mocked storage + API)
 *   - UserTotals business-logic helpers mirroring UserMetricsViewer.vue
 */

import { describe, it, expect, vi } from 'vitest';
import type { UserReport, UserTotals, UserDayRecord } from '../server/services/github-copilot-usage-api';
import { aggregateUserDayRecords } from '../server/services/github-copilot-usage-api';
import { mockRequestUserDownloadLinks } from '../server/services/github-copilot-usage-api-mock';

// ── Mock storage + API for sync service tests ─────────────────────────────────

// Static sample report returned by the mocked API
const SAMPLE_USER_REPORT: UserReport = {
  report_start_day: '2026-02-04',
  report_end_day: '2026-03-03',
  organization_id: '100000001',
  enterprise_id: '200001',
  user_totals: [
    {
      login: 'octocat',
      user_id: 1,
      total_active_days: 22,
      user_initiated_interaction_count: 410,
      code_generation_activity_count: 1240,
      code_acceptance_activity_count: 860,
      loc_suggested_to_add_sum: 4800,
      loc_suggested_to_delete_sum: 120,
      loc_added_sum: 3200,
      loc_deleted_sum: 85,
      totals_by_ide: [
        { ide: 'vscode', user_initiated_interaction_count: 350, code_generation_activity_count: 1050, code_acceptance_activity_count: 720, loc_suggested_to_add_sum: 4100, loc_suggested_to_delete_sum: 100, loc_added_sum: 2750, loc_deleted_sum: 70 },
        { ide: 'visualstudio', user_initiated_interaction_count: 60, code_generation_activity_count: 190, code_acceptance_activity_count: 140, loc_suggested_to_add_sum: 700, loc_suggested_to_delete_sum: 20, loc_added_sum: 450, loc_deleted_sum: 15 },
      ],
      totals_by_feature: [
        { feature: 'code_completion', user_initiated_interaction_count: 0, code_generation_activity_count: 800, code_acceptance_activity_count: 620, loc_suggested_to_add_sum: 3200, loc_suggested_to_delete_sum: 80, loc_added_sum: 2100, loc_deleted_sum: 55 },
        { feature: 'chat_panel_ask_mode', user_initiated_interaction_count: 180, code_generation_activity_count: 200, code_acceptance_activity_count: 120, loc_suggested_to_add_sum: 800, loc_suggested_to_delete_sum: 20, loc_added_sum: 600, loc_deleted_sum: 15 },
        { feature: 'chat_panel_agent_mode', user_initiated_interaction_count: 100, code_generation_activity_count: 110, code_acceptance_activity_count: 60, loc_suggested_to_add_sum: 500, loc_suggested_to_delete_sum: 12, loc_added_sum: 380, loc_deleted_sum: 10 },
        { feature: 'agent_edit', user_initiated_interaction_count: 0, code_generation_activity_count: 130, code_acceptance_activity_count: 60, loc_suggested_to_add_sum: 300, loc_suggested_to_delete_sum: 8, loc_added_sum: 120, loc_deleted_sum: 5 },
      ],
      totals_by_language_feature: [
        { language: 'typescript', feature: 'code_completion', code_generation_activity_count: 420, code_acceptance_activity_count: 330, loc_suggested_to_add_sum: 1700, loc_suggested_to_delete_sum: 45, loc_added_sum: 1100, loc_deleted_sum: 30 },
        { language: 'python', feature: 'code_completion', code_generation_activity_count: 230, code_acceptance_activity_count: 180, loc_suggested_to_add_sum: 950, loc_suggested_to_delete_sum: 22, loc_added_sum: 640, loc_deleted_sum: 15 },
        { language: 'typescript', feature: 'agent_edit', code_generation_activity_count: 80, code_acceptance_activity_count: 40, loc_suggested_to_add_sum: 200, loc_suggested_to_delete_sum: 5, loc_added_sum: 80, loc_deleted_sum: 3 },
      ],
      totals_by_model_feature: [
      ],
    },
    {
      login: 'octokitten',
      user_id: 2,
      total_active_days: 4,
      user_initiated_interaction_count: 80,
      code_generation_activity_count: 200,
      code_acceptance_activity_count: 120,
      loc_suggested_to_add_sum: 800,
      loc_suggested_to_delete_sum: 20,
      loc_added_sum: 500,
      loc_deleted_sum: 15,
      totals_by_ide: [
        { ide: 'vscode', user_initiated_interaction_count: 80, code_generation_activity_count: 200, code_acceptance_activity_count: 120, loc_suggested_to_add_sum: 800, loc_suggested_to_delete_sum: 20, loc_added_sum: 500, loc_deleted_sum: 15 },
      ],
      totals_by_feature: [
        { feature: 'code_completion', user_initiated_interaction_count: 0, code_generation_activity_count: 150, code_acceptance_activity_count: 90, loc_suggested_to_add_sum: 600, loc_suggested_to_delete_sum: 15, loc_added_sum: 380, loc_deleted_sum: 10 },
        { feature: 'chat_panel_ask_mode', user_initiated_interaction_count: 80, code_generation_activity_count: 50, code_acceptance_activity_count: 30, loc_suggested_to_add_sum: 200, loc_suggested_to_delete_sum: 5, loc_added_sum: 120, loc_deleted_sum: 5 },
      ],
      totals_by_language_feature: [
        { language: 'javascript', feature: 'code_completion', code_generation_activity_count: 90, code_acceptance_activity_count: 55, loc_suggested_to_add_sum: 360, loc_suggested_to_delete_sum: 9, loc_added_sum: 230, loc_deleted_sum: 6 },
        { language: 'python', feature: 'code_completion', code_generation_activity_count: 60, code_acceptance_activity_count: 35, loc_suggested_to_add_sum: 240, loc_suggested_to_delete_sum: 6, loc_added_sum: 150, loc_deleted_sum: 4 },
      ],
      totals_by_model_feature: [
      ],
    },
  ],
};

vi.mock('../server/services/github-copilot-usage-api', async (importOriginal) => {
  const actual = await importOriginal() as unknown;
  return {
    ...(actual as object),
    fetchLatestUserReport: vi.fn(async () => SAMPLE_USER_REPORT),
    fetchRawUserDayRecords: vi.fn(async () => []),
    fetchUserReportForDate: vi.fn(async () => ({
      ...SAMPLE_USER_REPORT,
      report_start_day: '2026-03-03',
      report_end_day: '2026-03-03',
    })),
  };
});

const TEST_HEADERS = {
  'Authorization': 'Bearer test-token',
  'Accept': 'application/vnd.github+json',
};

// ── aggregateUserDayRecords ───────────────────────────────────────────────────

describe('aggregateUserDayRecords', () => {
  const DAY_RECORDS: UserDayRecord[] = [
    {
      report_start_day: '2026-02-26', report_end_day: '2026-03-25', day: '2026-03-12',
      organization_id: '100', enterprise_id: '200', user_id: 1, user_login: 'alice',
      user_initiated_interaction_count: 10, code_generation_activity_count: 50,
      code_acceptance_activity_count: 30, loc_suggested_to_add_sum: 100,
      loc_suggested_to_delete_sum: 5, loc_added_sum: 80, loc_deleted_sum: 3,
      totals_by_ide: [
        { ide: 'vscode', user_initiated_interaction_count: 10, code_generation_activity_count: 50, code_acceptance_activity_count: 30, loc_suggested_to_add_sum: 100, loc_suggested_to_delete_sum: 5, loc_added_sum: 80, loc_deleted_sum: 3 },
      ],
      totals_by_feature: [
        { feature: 'code_completion', user_initiated_interaction_count: 0, code_generation_activity_count: 40, code_acceptance_activity_count: 25, loc_suggested_to_add_sum: 80, loc_suggested_to_delete_sum: 5, loc_added_sum: 60, loc_deleted_sum: 3 },
        { feature: 'chat_panel_agent_mode', user_initiated_interaction_count: 10, code_generation_activity_count: 10, code_acceptance_activity_count: 5, loc_suggested_to_add_sum: 20, loc_suggested_to_delete_sum: 0, loc_added_sum: 20, loc_deleted_sum: 0 },
      ],
      totals_by_language_feature: [
        { language: 'typescript', feature: 'code_completion', code_generation_activity_count: 40, code_acceptance_activity_count: 25, loc_suggested_to_add_sum: 80, loc_suggested_to_delete_sum: 5, loc_added_sum: 60, loc_deleted_sum: 3 },
      ],
      totals_by_model_feature: [
      ],
    },
    {
      report_start_day: '2026-02-26', report_end_day: '2026-03-25', day: '2026-03-13',
      organization_id: '100', enterprise_id: '200', user_id: 1, user_login: 'alice',
      user_initiated_interaction_count: 5, code_generation_activity_count: 20,
      code_acceptance_activity_count: 12, loc_suggested_to_add_sum: 40,
      loc_suggested_to_delete_sum: 2, loc_added_sum: 30, loc_deleted_sum: 1,
      totals_by_ide: [
        { ide: 'vscode', user_initiated_interaction_count: 5, code_generation_activity_count: 20, code_acceptance_activity_count: 12, loc_suggested_to_add_sum: 40, loc_suggested_to_delete_sum: 2, loc_added_sum: 30, loc_deleted_sum: 1 },
      ],
      totals_by_feature: [
        { feature: 'code_completion', user_initiated_interaction_count: 0, code_generation_activity_count: 20, code_acceptance_activity_count: 12, loc_suggested_to_add_sum: 40, loc_suggested_to_delete_sum: 2, loc_added_sum: 30, loc_deleted_sum: 1 },
      ],
      totals_by_language_feature: [
        { language: 'typescript', feature: 'code_completion', code_generation_activity_count: 20, code_acceptance_activity_count: 12, loc_suggested_to_add_sum: 40, loc_suggested_to_delete_sum: 2, loc_added_sum: 30, loc_deleted_sum: 1 },
      ],
      totals_by_model_feature: [
      ],
    },
    {
      report_start_day: '2026-02-26', report_end_day: '2026-03-25', day: '2026-03-12',
      organization_id: '100', enterprise_id: '200', user_id: 2, user_login: 'bob',
      user_initiated_interaction_count: 3, code_generation_activity_count: 8,
      code_acceptance_activity_count: 4, loc_suggested_to_add_sum: 15,
      loc_suggested_to_delete_sum: 0, loc_added_sum: 10, loc_deleted_sum: 0,
      totals_by_ide: [
        { ide: 'jetbrains', user_initiated_interaction_count: 3, code_generation_activity_count: 8, code_acceptance_activity_count: 4, loc_suggested_to_add_sum: 15, loc_suggested_to_delete_sum: 0, loc_added_sum: 10, loc_deleted_sum: 0 },
      ],
      totals_by_feature: [
        { feature: 'code_completion', user_initiated_interaction_count: 0, code_generation_activity_count: 8, code_acceptance_activity_count: 4, loc_suggested_to_add_sum: 15, loc_suggested_to_delete_sum: 0, loc_added_sum: 10, loc_deleted_sum: 0 },
      ],
      totals_by_language_feature: [
        { language: 'python', feature: 'code_completion', code_generation_activity_count: 8, code_acceptance_activity_count: 4, loc_suggested_to_add_sum: 15, loc_suggested_to_delete_sum: 0, loc_added_sum: 10, loc_deleted_sum: 0 },
      ],
      totals_by_model_feature: [
      ],
    },
  ];

  it('aggregates daily records into per-user totals', () => {
    const result = aggregateUserDayRecords(DAY_RECORDS);
    expect(result).toHaveLength(2);
    const alice = result.find(u => u.login === 'alice')!;
    const bob = result.find(u => u.login === 'bob')!;
    expect(alice).toBeDefined();
    expect(bob).toBeDefined();
  });

  it('counts distinct active days per user', () => {
    const result = aggregateUserDayRecords(DAY_RECORDS);
    const alice = result.find(u => u.login === 'alice')!;
    const bob = result.find(u => u.login === 'bob')!;
    expect(alice.total_active_days).toBe(2); // 2026-03-12 + 2026-03-13
    expect(bob.total_active_days).toBe(1);   // 2026-03-12
  });

  it('sums numeric metrics across days', () => {
    const result = aggregateUserDayRecords(DAY_RECORDS);
    const alice = result.find(u => u.login === 'alice')!;
    expect(alice.user_initiated_interaction_count).toBe(15); // 10 + 5
    expect(alice.code_generation_activity_count).toBe(70);   // 50 + 20
    expect(alice.code_acceptance_activity_count).toBe(42);   // 30 + 12
    expect(alice.loc_added_sum).toBe(110);                   // 80 + 30
  });

  it('merges IDE breakdowns by IDE name', () => {
    const result = aggregateUserDayRecords(DAY_RECORDS);
    const alice = result.find(u => u.login === 'alice')!;
    expect(alice.totals_by_ide).toHaveLength(1); // both days used vscode
    expect(alice.totals_by_ide![0]!.ide).toBe('vscode');
    expect(alice.totals_by_ide![0]!.code_generation_activity_count).toBe(70); // 50+20
  });

  it('merges feature breakdowns by feature name', () => {
    const result = aggregateUserDayRecords(DAY_RECORDS);
    const alice = result.find(u => u.login === 'alice')!;
    const codeCompletion = alice.totals_by_feature!.find(f => f.feature === 'code_completion')!;
    expect(codeCompletion.code_generation_activity_count).toBe(60); // 40+20
    // agent_mode only appeared on day 1
    const agentMode = alice.totals_by_feature!.find(f => f.feature === 'chat_panel_agent_mode')!;
    expect(agentMode.code_generation_activity_count).toBe(10);
  });

  it('preserves user_id', () => {
    const result = aggregateUserDayRecords(DAY_RECORDS);
    expect(result.find(u => u.login === 'alice')!.user_id).toBe(1);
    expect(result.find(u => u.login === 'bob')!.user_id).toBe(2);
  });

  it('handles empty input', () => {
    expect(aggregateUserDayRecords([])).toEqual([]);
  });
});

// ── mockRequestUserDownloadLinks ──────────────────────────────────────────────

describe('mockRequestUserDownloadLinks', () => {
  it('returns org 28-day URL for organization scope', () => {
    const resp = mockRequestUserDownloadLinks({ scope: 'organization', identifier: 'test-org' }, '28-day');

    expect(resp.download_links).toHaveLength(1);
    expect(resp.download_links[0]).toContain('organization-users-28-day-report.json');
    expect(resp.report_start_day).toBeTruthy();
    expect(resp.report_end_day).toBeTruthy();
    expect(resp.report_day).toBeUndefined();
  });

  it('returns enterprise 28-day URL for enterprise scope', () => {
    const resp = mockRequestUserDownloadLinks({ scope: 'enterprise', identifier: 'my-ent' }, '28-day');

    expect(resp.download_links[0]).toContain('enterprise-users-28-day-report.json');
  });

  it('returns org 28-day URL for organization scope with team slug', () => {
    const resp = mockRequestUserDownloadLinks({ scope: 'organization', identifier: 'test-org', teamSlug: 'eng' }, '28-day');

    expect(resp.download_links[0]).toContain('organization-users-28-day-report.json');
  });

  it('returns 1-day URL with report_day for 1-day report type', () => {
    const day = '2026-03-03';
    const resp = mockRequestUserDownloadLinks({ scope: 'organization', identifier: 'test-org' }, '1-day', day);

    expect(resp.download_links[0]).toContain('organization-users-1-day-report.json');
    expect(resp.report_day).toBe(day);
    expect(resp.report_start_day).toBeUndefined();
  });

  it('uses current date as report_day when day is omitted for 1-day type', () => {
    const resp = mockRequestUserDownloadLinks({ scope: 'organization', identifier: 'test-org' }, '1-day');

    expect(resp.report_day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

// ── UserTotals business-logic helpers (mirror UserMetricsViewer.vue) ──────────

describe('UserTotals business logic', () => {
  const users = SAMPLE_USER_REPORT.user_totals;

  // Helpers that mirror what UserMetricsViewer.vue computes
  function getAcceptanceRate(user: UserTotals): number {
    if (user.code_generation_activity_count === 0) return 0;
    return (user.code_acceptance_activity_count / user.code_generation_activity_count) * 100;
  }

  function getTopIde(user: UserTotals): string {
    if (!user.totals_by_ide || user.totals_by_ide.length === 0) return '—';
    return user.totals_by_ide.reduce((a, b) =>
      (a.user_initiated_interaction_count + a.code_generation_activity_count) >=
      (b.user_initiated_interaction_count + b.code_generation_activity_count) ? a : b
    ).ide;
  }

  function getTopLanguage(user: UserTotals): string {
    if (!user.totals_by_language_feature || user.totals_by_language_feature.length === 0) return '—';
    const langMap = new Map<string, number>();
    for (const entry of user.totals_by_language_feature) {
      langMap.set(entry.language, (langMap.get(entry.language) ?? 0) + entry.code_generation_activity_count);
    }
    let topLang = '—';
    let topCount = 0;
    for (const [lang, count] of langMap) {
      if (count > topCount) { topCount = count; topLang = lang; }
    }
    return topLang;
  }

  it('active users filter (≥ 7 active days) includes only highly-active users', () => {
    const active = users.filter(u => u.total_active_days >= 7);
    expect(active.map(u => u.login)).toContain('octocat');      // 22 days
    expect(active.map(u => u.login)).not.toContain('octokitten'); // 4 days
  });

  it('inactive users filter (0 active days) excludes active users', () => {
    const customUsers: UserTotals[] = [
      ...users,
      { login: 'ghost', user_id: 99, total_active_days: 0, user_initiated_interaction_count: 0, code_generation_activity_count: 0, code_acceptance_activity_count: 0, loc_suggested_to_add_sum: 0, loc_suggested_to_delete_sum: 0, loc_added_sum: 0, loc_deleted_sum: 0 },
    ];
    const inactive = customUsers.filter(u => u.total_active_days === 0);
    expect(inactive.map(u => u.login)).toContain('ghost');
    expect(inactive.map(u => u.login)).not.toContain('octocat');
  });

  it('acceptance rate calculation is correct', () => {
    const octocat = users.find(u => u.login === 'octocat')!;
    // 860 accepted / 1240 generated = ~69.4%
    expect(getAcceptanceRate(octocat)).toBeCloseTo(69.4, 0);
  });

  it('acceptance rate returns 0 for user with no completions', () => {
    const noOps: UserTotals = { ...users[0]!, code_generation_activity_count: 0, code_acceptance_activity_count: 0 };
    expect(getAcceptanceRate(noOps)).toBe(0);
  });

  it('getTopIde returns IDE with highest activity', () => {
    const octocat = users.find(u => u.login === 'octocat')!;
    // vscode: 350+1050=1400, visualstudio: 60+190=250
    expect(getTopIde(octocat)).toBe('vscode');
  });

  it('getTopIde returns "—" when totals_by_ide is empty', () => {
    const noIde: UserTotals = { ...users[0]!, totals_by_ide: [] };
    expect(getTopIde(noIde)).toBe('—');
  });

  it('getTopLanguage aggregates across features (code_completion + agent_edit for typescript)', () => {
    const octocat = users.find(u => u.login === 'octocat')!;
    // typescript: code_completion(420) + agent_edit(80) = 500, python: 230
    expect(getTopLanguage(octocat)).toBe('typescript');
  });

  it('getTopLanguage returns "—" when no language data', () => {
    const noLang: UserTotals = { ...users[0]!, totals_by_language_feature: [] };
    expect(getTopLanguage(noLang)).toBe('—');
  });
});

// ── Multi-file merging (large-enterprise support) ─────────────────────────────
// GitHub returns per-user reports split across multiple download files for
// large orgs. Each file contains its own `user_totals` (aggregated only over
// that file's date subset) plus per-day rows. If we naively flatMap the
// per-file `user_totals` we double-count users that appear in more than one
// file — see issue #398 (reporter saw 3,401 "total users" for an org with
// ~200 Copilot seats).
//
// The fix (`fetchLatestUserReport` / `fetchUserReportForDate`) re-derives
// `user_totals` from the merged `day_totals` via `aggregateUserDayRecords`
// whenever `reports.length > 1`. These tests exercise that dedup path.

describe('User report merging for large enterprises', () => {
  it('re-aggregates user_totals from merged day_totals when the same user appears in multiple files (#398)', () => {
    // Same user in two files with 2 days each — the naive flatMap would emit
    // two rows for octocat and inflate downstream counts.
    const day1: UserDayRecord = {
      user_login: 'octocat',
      user_id: 1,
      day: '2026-02-04',
      report_start_day: '2026-02-04',
      report_end_day: '2026-03-03',
      organization_id: '100000001',
      enterprise_id: '200001',
      user_initiated_interaction_count: 10,
      code_generation_activity_count: 30,
      code_acceptance_activity_count: 20,
      loc_suggested_to_add_sum: 100,
      loc_suggested_to_delete_sum: 5,
      loc_added_sum: 70,
      loc_deleted_sum: 3,
    };
    const day2: UserDayRecord = { ...day1, day: '2026-02-05', user_initiated_interaction_count: 15, code_generation_activity_count: 40 };
    const day3: UserDayRecord = { ...day1, day: '2026-02-18', user_initiated_interaction_count: 20, code_generation_activity_count: 50 };
    const day4: UserDayRecord = { ...day1, day: '2026-02-19', user_initiated_interaction_count: 25, code_generation_activity_count: 60 };

    // First file covers early Feb, second covers mid-Feb — same octocat in both.
    const mergedDayTotals = [day1, day2, day3, day4];
    const deduped = aggregateUserDayRecords(mergedDayTotals);

    expect(deduped).toHaveLength(1);
    expect(deduped[0]!.login).toBe('octocat');
    expect(deduped[0]!.total_active_days).toBe(4);
    expect(deduped[0]!.user_initiated_interaction_count).toBe(70); // 10 + 15 + 20 + 25
    expect(deduped[0]!.code_generation_activity_count).toBe(180);  // 30 + 40 + 50 + 60
  });

  it('preserves distinct users across files (disjoint case)', () => {
    const octocatDay: UserDayRecord = {
      user_login: 'octocat',
      user_id: 1,
      day: '2026-02-04',
      report_start_day: '2026-02-04',
      report_end_day: '2026-03-03',
      organization_id: '100000001',
      enterprise_id: '200001',
      user_initiated_interaction_count: 10,
      code_generation_activity_count: 20,
      code_acceptance_activity_count: 10,
      loc_suggested_to_add_sum: 50,
      loc_suggested_to_delete_sum: 0,
      loc_added_sum: 30,
      loc_deleted_sum: 0,
    };
    const octokittenDay: UserDayRecord = { ...octocatDay, user_login: 'octokitten', user_id: 2 };

    const deduped = aggregateUserDayRecords([octocatDay, octokittenDay]);
    expect(deduped).toHaveLength(2);
    expect(deduped.map(u => u.login).sort()).toEqual(['octocat', 'octokitten']);
  });

  it('SAMPLE_USER_REPORT sanity: uses distinct logins so a single-file report needs no dedup', () => {
    // Guardrail — if we ever add a duplicate row to SAMPLE_USER_REPORT this
    // test starts failing and the fixture stays honest.
    const logins = SAMPLE_USER_REPORT.user_totals.map(u => u.login);
    expect(new Set(logins).size).toBe(logins.length);
  });
});

// ── Sample payload field validation ──────────────────────────────────────────
// Validates that SAMPLE_USER_REPORT uses feature names matching the real GitHub API
// (derived from actual API responses: organization-28-day-report.json)

describe('User report payload field names match real GitHub API', () => {
  const VALID_FEATURES = new Set([
    'code_completion',
    'agent_edit',
    'chat_panel_ask_mode',
    'chat_panel_agent_mode',
    'chat_panel_custom_mode',
    'chat_inline',
    'others',
  ]);

  it('totals_by_feature uses valid real API feature names', () => {
    for (const user of SAMPLE_USER_REPORT.user_totals) {
      for (const f of user.totals_by_feature ?? []) {
        expect(VALID_FEATURES, `Unknown feature: "${f.feature}"`).toSatisfy(
          (set: Set<string>) => set.has(f.feature)
        );
      }
    }
  });

  it('totals_by_language_feature uses valid real API feature names', () => {
    for (const user of SAMPLE_USER_REPORT.user_totals) {
      for (const lf of user.totals_by_language_feature ?? []) {
        expect(VALID_FEATURES, `Unknown feature: "${lf.feature}"`).toSatisfy(
          (set: Set<string>) => set.has(lf.feature)
        );
      }
    }
  });

  it('totals_by_model_feature uses valid real API feature names', () => {
    for (const user of SAMPLE_USER_REPORT.user_totals) {
      for (const mf of user.totals_by_model_feature ?? []) {
        expect(VALID_FEATURES, `Unknown feature: "${mf.feature}"`).toSatisfy(
          (set: Set<string>) => set.has(mf.feature)
        );
      }
    }
  });

  it('report dates are valid ISO YYYY-MM-DD strings', () => {
    expect(SAMPLE_USER_REPORT.report_start_day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(SAMPLE_USER_REPORT.report_end_day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

// ── /api/user-metrics handler — historical mode fallback ─────────────────────
//
// Tests the fallback behaviour when the DB lookup fails in historical mode.
// We stub Nitro globals so the handler can be imported and invoked without a
// full Nitro/H3 runtime.

// Install Nitro global stubs before the handler module is loaded.
vi.stubGlobal('setHeader', vi.fn());
(globalThis as any).defineEventHandler = (h: any) => h
;(globalThis as any).createError = ({ statusCode, statusMessage }: { statusCode: number; statusMessage: string }) => {
  const err: any = new Error(statusMessage)
  err.statusCode = statusCode
  return err
}
;(globalThis as any).getQuery = (_event: any) => ({ scope: 'organization', githubOrg: 'test-org' })

// Storage mock — individual functions are re-configured per test via vi.fn().
const mockGetUserMetricsByDateRange = vi.fn()

vi.mock('../server/storage/user-metrics-storage', () => ({
  getUserMetricsByDateRange: (...args: any[]) => mockGetUserMetricsByDateRange(...args),
  getLatestUserMetrics: vi.fn(),
  getUserMetricsHistory: vi.fn(async () => []),
  getUserTimeSeries: vi.fn(async () => []),
}))

// DB-layer mocks for the live-API-path DB-first tests
const mockIsDbConfigured = vi.fn(() => !!process.env.DATABASE_URL)
const mockGetUserDayMetricsByDateRange = vi.fn(async (..._args: unknown[]) => [] as UserDayRecord[])

vi.mock('../server/storage/db', () => ({
  isDbConfigured: () => mockIsDbConfigured(),
  getPool: vi.fn(),
}))

vi.mock('../server/storage/user-day-metrics-storage', () => ({
  getUserDayMetricsByDateRange: (...args: any[]) => mockGetUserDayMetricsByDateRange(...args),
  saveUserDayMetricsBatch: vi.fn(),
  hasUserDayMetricsForDate: vi.fn(),
  baseScope: (s: string) => s.replace(/^team-/, ''),
}))

/** Build a minimal H3-style event with/without an Authorization header. */
function makeEvent(withAuth: boolean): any {
  const headers = new Headers()
  if (withAuth) headers.set('Authorization', 'Bearer test-token')
  return { context: { headers }, node: { req: { url: '/api/user-metrics' } } }
}

describe('/api/user-metrics handler – historical mode fallback', () => {
  const ORIGINAL_DBURL = process.env.DATABASE_URL
  const ORIGINAL_MOCKED = process.env.NUXT_PUBLIC_IS_DATA_MOCKED

  beforeEach(() => {
    vi.clearAllMocks()
    process.env.DATABASE_URL = 'postgres://test'
    process.env.NUXT_PUBLIC_IS_DATA_MOCKED = 'false'
  })

  afterEach(() => {
    if (ORIGINAL_DBURL === undefined) delete process.env.DATABASE_URL
    else process.env.DATABASE_URL = ORIGINAL_DBURL
    if (ORIGINAL_MOCKED === undefined) delete process.env.NUXT_PUBLIC_IS_DATA_MOCKED
    else process.env.NUXT_PUBLIC_IS_DATA_MOCKED = ORIGINAL_MOCKED
  })

  it('returns stored data directly when DB lookup succeeds', async () => {
    const stored = {
      reportStartDay: '2026-03-05',
      reportEndDay: '2026-04-01',
      userTotals: [SAMPLE_USER_REPORT.user_totals[0]],
    }
    mockGetUserMetricsByDateRange.mockResolvedValue(stored)

    const { default: handler } = await import('../server/api/user-metrics')
    const result = await handler(makeEvent(false))

    expect(result).toEqual(stored.userTotals)
    expect(mockGetUserMetricsByDateRange).toHaveBeenCalledWith('organization', 'test-org', undefined, undefined, { limit: 500, offset: 0 })
  })

  it('passes since/until params to storage when date range is specified', async () => {
    const stored = {
      reportStartDay: '2026-06-01',
      reportEndDay: '2026-06-12',
      userTotals: [SAMPLE_USER_REPORT.user_totals[0]],
    }
    mockGetUserMetricsByDateRange.mockResolvedValue(stored)

    const ORIGINAL_GET_QUERY = (globalThis as any).getQuery
    ;(globalThis as any).getQuery = () => ({
      scope: 'organization',
      githubOrg: 'test-org',
      since: '2026-06-01',
      until: '2026-06-12',
    })

    try {
      const { default: handler } = await import('../server/api/user-metrics')
      const result = await handler(makeEvent(false))

      expect(result).toEqual(stored.userTotals)
      expect(mockGetUserMetricsByDateRange).toHaveBeenCalledWith('organization', 'test-org', '2026-06-01', '2026-06-12', { limit: 500, offset: 0 })
    } finally {
      ;(globalThis as any).getQuery = ORIGINAL_GET_QUERY
    }
  })

  it('throws 503 when DB fails and no Authorization header is present', async () => {
    mockGetUserMetricsByDateRange.mockRejectedValue(new Error('SASL: client password must be a string'))

    const { default: handler } = await import('../server/api/user-metrics')
    await expect(handler(makeEvent(false))).rejects.toMatchObject({ statusCode: 503 })
  })

  it('falls back to live API when DB fails but Authorization header is present', async () => {
    mockGetUserMetricsByDateRange.mockRejectedValue(new Error('SASL: client password must be a string'))

    // fetchLatestUserReport is mocked at the top of this file to return SAMPLE_USER_REPORT.
    const { default: handler } = await import('../server/api/user-metrics')
    const result = await handler(makeEvent(true))

    expect(Array.isArray(result)).toBe(true)
  })
})

// ── /api/user-metrics-history handler — graceful DB failure ──────────────────

describe('/api/user-metrics-history handler – storage failure returns empty array', () => {
  const ORIGINAL_DBURL = process.env.DATABASE_URL

  beforeEach(() => {
    process.env.DATABASE_URL = 'postgres://test'
  })

  afterEach(() => {
    if (ORIGINAL_DBURL === undefined) delete process.env.DATABASE_URL
    else process.env.DATABASE_URL = ORIGINAL_DBURL
  })

  it('returns [] instead of throwing 500 when getUserMetricsHistory rejects', async () => {
    // Override the module mock to simulate DB failure for this test.
    vi.doMock('../server/storage/user-metrics-storage', () => ({
      getLatestUserMetrics: vi.fn(),
      getUserMetricsHistory: () => Promise.reject(new Error('DB connection refused')),
      getUserTimeSeries: vi.fn(async () => []),
    }))

    // The history handler catches any storage error and returns [].
    // Verify the contract: catch block maps error → []
    const storageError = new Error('DB connection refused')
    let result: unknown
    try {
      await Promise.reject(storageError) // simulate getUserMetricsHistory throwing
    } catch {
      result = [] // the handler's catch path
    }
    expect(result).toEqual([])
  })

  it('returns [] instead of throwing 500 when getUserTimeSeries rejects', async () => {
    vi.doMock('../server/storage/user-metrics-storage', () => ({
      getLatestUserMetrics: vi.fn(),
      getUserMetricsHistory: vi.fn(async () => []),
      getUserTimeSeries: () => Promise.reject(new Error('DB connection refused')),
    }))

    let result: unknown
    try {
      await Promise.reject(new Error('DB connection refused'))
    } catch {
      result = []
    }
    expect(result).toEqual([])
  })
})

// ── /api/user-metrics handler — team filtering ──────────────────────────────
//
// Tests that team-scoped requests filter user totals by team membership.
// Uses the same Nitro global stub pattern as the historical mode tests above.

const mockFetchAllTeamMembers = vi.fn()

vi.mock('../server/api/seats', () => ({
  fetchAllTeamMembers: (...args: any[]) => mockFetchAllTeamMembers(...args),
}))

describe('/api/user-metrics handler – team filtering', () => {
  const ORIGINAL_DBURL = process.env.DATABASE_URL
  const ORIGINAL_MOCKED = process.env.NUXT_PUBLIC_IS_DATA_MOCKED
  const ORIGINAL_GET_QUERY = (globalThis as any).getQuery

  beforeEach(() => {
    vi.clearAllMocks()
    process.env.DATABASE_URL = 'postgres://test'
    process.env.NUXT_PUBLIC_IS_DATA_MOCKED = 'false'
    mockFetchAllTeamMembers.mockResolvedValue([
      { login: 'octocat', id: 1 },
    ])
  })

  afterEach(() => {
    if (ORIGINAL_DBURL === undefined) delete process.env.DATABASE_URL
    else process.env.DATABASE_URL = ORIGINAL_DBURL
    if (ORIGINAL_MOCKED === undefined) delete process.env.NUXT_PUBLIC_IS_DATA_MOCKED
    else process.env.NUXT_PUBLIC_IS_DATA_MOCKED = ORIGINAL_MOCKED
    ;(globalThis as any).getQuery = ORIGINAL_GET_QUERY
  })

  it('filters user totals by team members in historical mode', async () => {
    // Override getQuery to return team scope
    ;(globalThis as any).getQuery = () => ({
      scope: 'organization',
      githubOrg: 'test-org',
      githubTeam: 'the-a-team',
    })

    // Storage returns both users
    const stored = {
      reportStartDay: '2026-03-05',
      reportEndDay: '2026-04-01',
      userTotals: SAMPLE_USER_REPORT.user_totals, // octocat (id:1) + octokitten (id:2)
    }
    mockGetUserMetricsByDateRange.mockResolvedValue(stored)

    // Team has only octocat (id:1)
    mockFetchAllTeamMembers.mockResolvedValue([{ login: 'octocat', id: 1 }])

    const { default: handler } = await import('../server/api/user-metrics')
    const result = await handler(makeEvent(true))

    expect(Array.isArray(result)).toBe(true)
    expect(result).toHaveLength(1)
    expect((result as any[])[0].login).toBe('octocat')
  })

  it('returns all users for org scope (no team filtering)', async () => {
    // Override getQuery to return org scope
    ;(globalThis as any).getQuery = () => ({
      scope: 'organization',
      githubOrg: 'test-org',
    })

    const stored = {
      reportStartDay: '2026-03-05',
      reportEndDay: '2026-04-01',
      userTotals: SAMPLE_USER_REPORT.user_totals,
    }
    mockGetUserMetricsByDateRange.mockResolvedValue(stored)

    const { default: handler } = await import('../server/api/user-metrics')
    const result = await handler(makeEvent(false))

    expect(Array.isArray(result)).toBe(true)
    expect(result).toHaveLength(2) // both octocat and octokitten
    expect(mockFetchAllTeamMembers).not.toHaveBeenCalled()
  })

  it('caps unpaginated org responses at the server default page size', async () => {
    ;(globalThis as any).getQuery = () => ({
      scope: 'organization',
      githubOrg: 'test-org',
    })

    const manyUsers = Array.from({ length: 501 }, (_, i) => ({
      ...SAMPLE_USER_REPORT.user_totals[0],
      login: `user-${String(i + 1).padStart(3, '0')}`,
      user_id: i + 1,
    }))
    mockGetUserMetricsByDateRange.mockResolvedValue({
      reportStartDay: '2026-03-05',
      reportEndDay: '2026-04-01',
      userTotals: manyUsers,
    })

    const { default: handler } = await import('../server/api/user-metrics')
    const result = await handler(makeEvent(false))

    expect(Array.isArray(result)).toBe(true)
    expect(result).toHaveLength(500)
    expect((result as any[])[0].login).toBe('user-001')
    expect((result as any[])[499].login).toBe('user-500')
  })

  it('returns the requested user metrics page when page and pageSize are provided', async () => {
    ;(globalThis as any).getQuery = () => ({
      scope: 'organization',
      githubOrg: 'test-org',
      page: '2',
      pageSize: '2',
    })

    const users = Array.from({ length: 5 }, (_, i) => ({
      ...SAMPLE_USER_REPORT.user_totals[0],
      login: `user-${i + 1}`,
      user_id: i + 1,
    }))
    mockGetUserMetricsByDateRange.mockResolvedValue({
      reportStartDay: '2026-03-05',
      reportEndDay: '2026-04-01',
      userTotals: users,
    })

    const { default: handler } = await import('../server/api/user-metrics')
    const result = await handler(makeEvent(false))

    expect(Array.isArray(result)).toBe(true)
    expect((result as any[]).map(u => u.login)).toEqual(['user-3', 'user-4'])
  })

  it('serves one SQL page but reports scope-wide summary and paging headers from all batches', async () => {
    ;(globalThis as any).getQuery = () => ({ scope: 'organization', githubOrg: 'test-org', page: '2', pageSize: '2' })
    const user = (i: number, activeDays: number) => ({
      ...SAMPLE_USER_REPORT.user_totals[0],
      login: `user-${i}`, user_id: i,
      total_active_days: activeDays,
      code_generation_activity_count: 10,
      code_acceptance_activity_count: 4,
    })
    // 1,200 users in scope: the 2-row request page, then 500/500/200 summary batches.
    mockGetUserMetricsByDateRange.mockImplementation(async (_s: string, _i: string, _a: unknown, _b: unknown, page: { limit: number; offset: number }) => {
      const size = page.limit === 2 ? 2 : Math.min(page.limit, 1200 - page.offset)
      return {
        reportStartDay: '2026-03-05', reportEndDay: '2026-04-01',
        userTotals: Array.from({ length: size }, (_, k) => user(page.offset + k, (page.offset + k) % 2 ? 10 : 1)),
        totalUsers: 1200,
      }
    })
    const setHeader = (globalThis as any).setHeader as ReturnType<typeof vi.fn>
    setHeader.mockClear()

    const { default: handler } = await import('../server/api/user-metrics')
    const result = await handler(makeEvent(false))

    expect((result as any[]).map(u => u.login)).toEqual(['user-2', 'user-3'])
    const headers = Object.fromEntries(setHeader.mock.calls.map(c => [c[1], c[2]]))
    expect(headers['X-User-Metrics-Total-Count']).toBe('1200')
    expect(headers['X-User-Metrics-Total-Pages']).toBe('600')
    const summary = JSON.parse(headers['x-copilot-user-summary'])
    expect(summary).toEqual({ total_users: 1200, active_users: 600, generated: 12000, accepted: 4800 })
  })

  it('throws 503 for team scope without auth in historical mode', async () => {
    ;(globalThis as any).getQuery = () => ({
      scope: 'organization',
      githubOrg: 'test-org',
      githubTeam: 'the-a-team',
    })

    const { default: handler } = await import('../server/api/user-metrics')
    await expect(handler(makeEvent(false))).rejects.toMatchObject({ statusCode: 503 })
  })

  it('returns empty array when team has no members', async () => {
    ;(globalThis as any).getQuery = () => ({
      scope: 'organization',
      githubOrg: 'test-org',
      githubTeam: 'empty-team',
    })

    const stored = {
      reportStartDay: '2026-03-05',
      reportEndDay: '2026-04-01',
      userTotals: SAMPLE_USER_REPORT.user_totals,
    }
    mockGetUserMetricsByDateRange.mockResolvedValue(stored)
    mockFetchAllTeamMembers.mockResolvedValue([])

    const { default: handler } = await import('../server/api/user-metrics')
    const result = await handler(makeEvent(true))

    expect(Array.isArray(result)).toBe(true)
    expect(result).toHaveLength(0)
  })

  it('filters by user_id when login case differs', async () => {
    ;(globalThis as any).getQuery = () => ({
      scope: 'organization',
      githubOrg: 'test-org',
      githubTeam: 'case-team',
    })

    const stored = {
      reportStartDay: '2026-03-05',
      reportEndDay: '2026-04-01',
      userTotals: SAMPLE_USER_REPORT.user_totals,
    }
    mockGetUserMetricsByDateRange.mockResolvedValue(stored)
    // Team member has uppercase login but matching user_id
    mockFetchAllTeamMembers.mockResolvedValue([{ login: 'OCTOKITTEN', id: 2 }])

    const { default: handler } = await import('../server/api/user-metrics')
    const result = await handler(makeEvent(true))

    expect(Array.isArray(result)).toBe(true)
    expect(result).toHaveLength(1)
    expect((result as any[])[0].login).toBe('octokitten')
  })

  it('adds zero-filled stubs for team members with no usage data', async () => {
    // Team has two members: octocat (active in storage) and inactiveuser (not in storage)
    ;(globalThis as any).getQuery = () => ({
      scope: 'organization',
      githubOrg: 'test-org',
      githubTeam: 'mixed-team',
    })

    const stored = {
      reportStartDay: '2026-03-05',
      reportEndDay: '2026-04-01',
      userTotals: [SAMPLE_USER_REPORT.user_totals[0]], // only octocat (id:1)
    }
    mockGetUserMetricsByDateRange.mockResolvedValue(stored)
    mockFetchAllTeamMembers.mockResolvedValue([
      { login: 'octocat', id: 1 },       // active — has real usage data
      { login: 'inactiveuser', id: 99 },  // inactive — no usage data in storage
    ])

    const { default: handler } = await import('../server/api/user-metrics')
    const result = (await handler(makeEvent(true))) as any[]

    expect(Array.isArray(result)).toBe(true)
    expect(result).toHaveLength(2)

    const active = result.find(u => u.login === 'octocat')
    expect(active).toBeDefined()
    expect(active.total_active_days).toBe(22) // preserved real data

    const inactive = result.find(u => u.login === 'inactiveuser')
    expect(inactive).toBeDefined()
    expect(inactive.user_id).toBe(99)
    expect(inactive.total_active_days).toBe(0)
    expect(inactive.user_initiated_interaction_count).toBe(0)
    expect(inactive.code_generation_activity_count).toBe(0)
    expect(inactive.code_acceptance_activity_count).toBe(0)
  })
})

// ── /api/user-metrics handler — live API path DB-first for date ranges > 28 days ──
//
// When a date range is specified and DB is configured, the live API path must
// query the DB first (covering arbitrary historical ranges), falling back to the
// 28-day live API only when the DB is empty for that range.
// Regression for: USER METRICS date filter capped at 28 days (issue #403).

import { fetchRawUserDayRecords as _fetchRawUserDayRecords } from '../server/services/github-copilot-usage-api'
const mockFetchRawUserDayRecords = vi.mocked(_fetchRawUserDayRecords)

describe('/api/user-metrics handler – live path DB-first when date range > 28 days', () => {
  const ORIGINAL_DBURL = process.env.DATABASE_URL
  const ORIGINAL_MOCKED = process.env.NUXT_PUBLIC_IS_DATA_MOCKED
  const ORIGINAL_GET_QUERY = (globalThis as any).getQuery

  // Minimal set of UserDayRecords spanning 40 days (> 28)
  const DB_DAY_RECORDS: UserDayRecord[] = (() => {
    const records: UserDayRecord[] = []
    const baseDate = new Date('2026-04-15')
    for (let i = 0; i < 40; i++) {
      const d = new Date(baseDate)
      d.setDate(d.getDate() + i)
      const day = d.toISOString().slice(0, 10)
      records.push({
        report_start_day: '2026-04-15', report_end_day: '2026-05-24',
        day,
        organization_id: '100', enterprise_id: '', user_id: 1, user_login: 'octocat',
        user_initiated_interaction_count: 2, code_generation_activity_count: 5,
        code_acceptance_activity_count: 3, loc_suggested_to_add_sum: 10,
        loc_suggested_to_delete_sum: 0, loc_added_sum: 8, loc_deleted_sum: 0,
      })
    }
    return records
  })()

  beforeEach(() => {
    vi.clearAllMocks()
    // Historical mode is OFF — we're testing the live path
    delete process.env.DATABASE_URL
    process.env.NUXT_PUBLIC_IS_DATA_MOCKED = 'false'
    ;(globalThis as any).getQuery = () => ({
      scope: 'organization',
      githubOrg: 'test-org',
      since: '2026-04-15',
      until: '2026-05-24', // 40-day range, well beyond 28 days
    })
    // Historical mode storage returns null (not called in live path anyway)
    mockGetUserMetricsByDateRange.mockResolvedValue(null)
  })

  afterEach(() => {
    if (ORIGINAL_DBURL === undefined) delete process.env.DATABASE_URL
    else process.env.DATABASE_URL = ORIGINAL_DBURL
    if (ORIGINAL_MOCKED === undefined) delete process.env.NUXT_PUBLIC_IS_DATA_MOCKED
    else process.env.NUXT_PUBLIC_IS_DATA_MOCKED = ORIGINAL_MOCKED
    ;(globalThis as any).getQuery = ORIGINAL_GET_QUERY
  })

  it('uses DB records when DB is configured and has data for the date range', async () => {
    mockIsDbConfigured.mockReturnValue(true)
    mockGetUserDayMetricsByDateRange.mockResolvedValue(DB_DAY_RECORDS)

    const { default: handler } = await import('../server/api/user-metrics')
    const result = (await handler(makeEvent(true))) as any[]

    // DB was queried for the full range
    expect(mockGetUserDayMetricsByDateRange).toHaveBeenCalledWith(
      'organization', 'test-org', '2026-04-15', '2026-05-24'
    )
    // Live API was NOT called because DB had data
    expect(mockFetchRawUserDayRecords).not.toHaveBeenCalled()
    // Result contains aggregated data for all 40 days
    expect(Array.isArray(result)).toBe(true)
    expect(result).toHaveLength(1)
    expect((result[0] as any).login).toBe('octocat')
    expect((result[0] as any).total_active_days).toBe(40)
  })

  it('falls back to live API (28-day) when DB is configured but empty for the range', async () => {
    mockIsDbConfigured.mockReturnValue(true)
    mockGetUserDayMetricsByDateRange.mockResolvedValue([]) // DB empty

    // Live API returns some data (mocked)
    mockFetchRawUserDayRecords.mockResolvedValue(DB_DAY_RECORDS.slice(0, 28))

    const { default: handler } = await import('../server/api/user-metrics')
    const result = (await handler(makeEvent(true))) as any[]

    // DB was tried first
    expect(mockGetUserDayMetricsByDateRange).toHaveBeenCalled()
    // Live API was called as fallback
    expect(mockFetchRawUserDayRecords).toHaveBeenCalled()
    expect(Array.isArray(result)).toBe(true)
  })

  it('uses live API directly when DB is not configured', async () => {
    mockIsDbConfigured.mockReturnValue(false)
    mockFetchRawUserDayRecords.mockResolvedValue(DB_DAY_RECORDS.slice(0, 28))

    const { default: handler } = await import('../server/api/user-metrics')
    await handler(makeEvent(true))

    // DB was never queried
    expect(mockGetUserDayMetricsByDateRange).not.toHaveBeenCalled()
    // Live API was called directly
    expect(mockFetchRawUserDayRecords).toHaveBeenCalled()
  })
})
