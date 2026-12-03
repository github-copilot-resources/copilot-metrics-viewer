import type { Metrics } from '@/model/Metrics';
import type { CopilotMetrics } from '@/model/Copilot_Metrics';
import type { Seat } from '@/model/Seat';

function csvCell(value: string | number | null | undefined): string {
  let text = String(value ?? '');
  // Quote escaping alone does not stop spreadsheets from evaluating formulas.
  if (typeof value === 'string' && (/^[\s\p{Cc}\p{Cf}]*[=+\-@]/u.test(text) || /^[\t\r]/.test(text))) {
    text = `'${text}`;
  }
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export interface CSVColumn { title: string; key: string }
export interface CSVSort { key: string; order?: 'asc' | 'desc' | boolean }

function columnValue(row: unknown, key: string): string | number | null | undefined {
  const value = key.split('.').reduce<unknown>((current, part) =>
    current != null && typeof current === 'object'
      ? (current as Record<string, unknown>)[part] : undefined, row);
  if (value == null || typeof value === 'string' || typeof value === 'number') return value;
  if (Array.isArray(value)) return value.join('; ');
  return typeof value === 'boolean' ? String(value) : '';
}

/** Export supplied permitted rows only; never discover users or expand server paging. */
export function convertTableToCSV(
  headers: readonly CSVColumn[], rows: readonly unknown[], search = '', sorts: readonly CSVSort[] = [],
  formatRow: (row: unknown) => unknown = row => row,
): string {
  const query = search.toLocaleLowerCase();
  const filtered = rows.filter(row => !query || headers.some(header =>
    String(columnValue(row, header.key) ?? '').toLocaleLowerCase().includes(query)));
  filtered.sort((a, b) => {
    for (const sort of sorts) {
      if (sort.order === false) continue;
      const av = String(columnValue(a, sort.key) ?? '').toLocaleLowerCase();
      const bv = String(columnValue(b, sort.key) ?? '').toLocaleLowerCase();
      let comparison = 0;
      if (av !== bv) {
        if (!av || !bv) comparison = !av ? -1 : 1;
        else if (!Number.isNaN(Number(av)) && !Number.isNaN(Number(bv))) comparison = Number(av) - Number(bv);
        else comparison = av.localeCompare(bv, undefined, { sensitivity: 'accent' });
      }
      if (comparison) return sort.order === 'desc' ? -comparison : comparison;
    }
    return 0;
  });
  if (!filtered.length) return '';
  return [headers.map(header => csvCell(header.title)).join(','),
    ...filtered.map(row => {
      const formatted = formatRow(row);
      return headers.map(header => csvCell(columnValue(formatted, header.key))).join(',');
    }),
  ].join('\r\n');
}

/** Serialize only the supplied, displayed seat page; never fetch or expand it. */
export function convertSeatPageToCSV(seats: readonly Seat[], firstRow = 1): string {
  if (seats.length === 0) return '';

  const headers = [
    'S.No', 'Login', 'GitHub ID', 'Assigning team', 'Assigned time',
    'Last Activity At', 'Last Activity Editor',
  ];
  const rows = seats.map((seat, index) => [
    firstRow + index,
    seat.login,
    seat.id,
    seat.team,
    [seat.created_at, seat.plan_type].filter(value => value != null && value !== '').join(' '),
    seat.last_activity_at,
    seat.last_activity_editor,
  ].map(csvCell).join(','));
  return [headers.join(','), ...rows].join('\r\n');
}

/**
 * Converts metrics data to CSV format
 * @param metrics - Array of metrics data
 * @returns CSV string ready for download
 */
export function convertMetricsToCSV(metrics: Metrics[]): string {
  if (!metrics || metrics.length === 0) {
    return '';
  }

  // Main metrics headers
  const mainHeaders = [
    'Date',
    'Total Suggestions',
    'Total Acceptances',
    'Total Lines Suggested',
    'Total Lines Accepted',
    'Total Active Users',
    'Total Chat Acceptances',
    'Total Chat Turns',
    'Total Active Chat Users',
    'Acceptance Rate by Count (%)',
    'Acceptance Rate by Lines (%)'
  ];

  // Create CSV rows for main metrics
  const csvRows: string[] = [];
  csvRows.push(mainHeaders.join(','));

  metrics.forEach(metric => {
    if (metric) {
      const row = [
        metric.day,
        metric.total_suggestions_count?.toString() || '0',
        metric.total_acceptances_count?.toString() || '0',
        metric.total_lines_suggested?.toString() || '0',
        metric.total_lines_accepted?.toString() || '0',
        metric.total_active_users?.toString() || '0',
        metric.total_chat_acceptances?.toString() || '0',
        metric.total_chat_turns?.toString() || '0',
        metric.total_active_chat_users?.toString() || '0',
        metric.acceptance_rate_by_count?.toFixed(2) || '0.00',
        metric.acceptance_rate_by_lines?.toFixed(2) || '0.00'
      ];
      csvRows.push(row.join(','));
    }
  });

  return csvRows.join('\n');
}

/**
 * Converts raw CopilotMetrics data to flattened CSV format by day
 * @param metrics - Array of CopilotMetrics data
 * @returns CSV string with all metrics flattened by day
 */
export function convertCopilotMetricsToCSV(metrics: CopilotMetrics[]): string {
  if (!metrics || metrics.length === 0) {
    return '';
  }

  // Create flattened rows for each day
  const flattenedRows: Record<string, string | number | boolean | null>[] = [];
  
  metrics.forEach(metric => {
    if (!metric) return;
    
    // IDE Code Completions - by Editor and Model and Language
    if (metric.copilot_ide_code_completions && metric.copilot_ide_code_completions.editors) {
      metric.copilot_ide_code_completions.editors.forEach(editor => {
        if (editor && editor.models) {
          editor.models.forEach(model => {
            if (model && model.languages) {
              model.languages.forEach(language => {
                if (language) {
                  flattenedRows.push({
                    date: metric.date,
                    total_active_users: metric.total_active_users,
                    total_engaged_users: metric.total_engaged_users,
                    feature_type: 'IDE Code Completions',
                    editor_name: editor.name,
                    model_name: model.name,
                    is_custom_model: model.is_custom_model,
                    custom_model_training_date: model.custom_model_training_date || '',
                    language_name: language.name,
                    feature_engaged_users: language.total_engaged_users,
                    suggestions_count: language.total_code_suggestions,
                    acceptances_count: language.total_code_acceptances,
                    lines_suggested: language.total_code_lines_suggested,
                    lines_accepted: language.total_code_lines_accepted,
                    chats: null,
                    chat_insertion_events: null,
                    chat_copy_events: null,
                    pr_summaries_created: null,
                    repository_name: null
                  });
                }
              });
            }
          });
        }
      });
    }

    // IDE Chat - by Editor and Model  
    if (metric.copilot_ide_chat && metric.copilot_ide_chat.editors) {
      metric.copilot_ide_chat.editors.forEach(editor => {
        if (editor && editor.models) {
          editor.models.forEach(model => {
            if (model) {
              flattenedRows.push({
                date: metric.date,
                total_active_users: metric.total_active_users,
                total_engaged_users: metric.total_engaged_users,
                feature_type: 'IDE Chat',
                editor_name: editor.name,
                model_name: model.name,
                is_custom_model: model.is_custom_model,
                custom_model_training_date: model.custom_model_training_date || '',
                language_name: null,
                feature_engaged_users: model.total_engaged_users,
                suggestions_count: null,
                acceptances_count: null,
                lines_suggested: null,
                lines_accepted: null,
                chats: model.total_chats,
                chat_insertion_events: model.total_chat_insertion_events,
                chat_copy_events: model.total_chat_copy_events,
                pr_summaries_created: null,
                repository_name: null
              });
            }
          });
        }
      });
    }

    // Dotcom Chat - by Model
    if (metric.copilot_dotcom_chat && metric.copilot_dotcom_chat.models) {
      metric.copilot_dotcom_chat.models.forEach(model => {
        if (model) {
          flattenedRows.push({
            date: metric.date,
            total_active_users: metric.total_active_users,
            total_engaged_users: metric.total_engaged_users,
            feature_type: 'Dotcom Chat',
            editor_name: null,
            model_name: model.name,
            is_custom_model: model.is_custom_model,
            custom_model_training_date: model.custom_model_training_date || '',
            language_name: null,
            feature_engaged_users: model.total_engaged_users,
            suggestions_count: null,
            acceptances_count: null,
            lines_suggested: null,
            lines_accepted: null,
            chats: model.total_chats,
            chat_insertion_events: null,
            chat_copy_events: null,
            pr_summaries_created: null,
            repository_name: null
          });
        }
      });
    }

    // Dotcom Pull Requests - by Repository and Model
    if (metric.copilot_dotcom_pull_requests && metric.copilot_dotcom_pull_requests.repositories) {
      metric.copilot_dotcom_pull_requests.repositories.forEach(repo => {
        if (repo && repo.models) {
          repo.models.forEach(model => {
            if (model) {
              flattenedRows.push({
                date: metric.date,
                total_active_users: metric.total_active_users,
                total_engaged_users: metric.total_engaged_users,
                feature_type: 'Dotcom Pull Requests',
                editor_name: null,
                model_name: model.name,
                is_custom_model: model.is_custom_model,
                custom_model_training_date: model.custom_model_training_date || '',
                language_name: null,
                feature_engaged_users: model.total_engaged_users,
                suggestions_count: null,
                acceptances_count: null,
                lines_suggested: null,
                lines_accepted: null,
                chats: null,
                chat_insertion_events: null,
                chat_copy_events: null,
                pr_summaries_created: model.total_pr_summaries_created,
                repository_name: repo.name
              });
            }
          });
        }
      });
    }
  });

  if (flattenedRows.length === 0) {
    return '';
  }

  // Define headers for flattened CSV
  const headers = [
    'Date',
    'Total Active Users',
    'Total Engaged Users',
    'Feature Type',
    'Editor Name',
    'Model Name',
    'Is Custom Model',
    'Custom Model Training Date',
    'Language Name',
    'Feature Engaged Users',
    'Suggestions Count',
    'Acceptances Count',
    'Lines Suggested',
    'Lines Accepted',
    'Chats',
    'Chat Insertion Events',
    'Chat Copy Events',
    'PR Summaries Created',
    'Repository Name'
  ];

  // Create CSV rows
  const csvRows: string[] = [];
  csvRows.push(headers.join(','));

  flattenedRows.forEach(row => {
    if (row) {
      const csvRow = [
        row.date,
        row.total_active_users?.toString() || '',
        row.total_engaged_users?.toString() || '',
        row.feature_type || '',
        row.editor_name || '',
        row.model_name || '',
        row.is_custom_model?.toString() || '',
        row.custom_model_training_date || '',
        row.language_name || '',
        row.feature_engaged_users?.toString() || '',
        row.suggestions_count?.toString() || '',
        row.acceptances_count?.toString() || '',
        row.lines_suggested?.toString() || '',
        row.lines_accepted?.toString() || '',
        row.chats?.toString() || '',
        row.chat_insertion_events?.toString() || '',
        row.chat_copy_events?.toString() || '',
        row.pr_summaries_created?.toString() || '',
        row.repository_name || ''
      ];
      csvRows.push(csvRow.join(','));
    }
  });

  return csvRows.join('\n');
}

/**
 * Triggers a CSV file download in the browser
 * @param csvContent - CSV content as string
 * @param filename - Name of the file to download
 */
export function downloadCSV(csvContent: string, filename: string): void {
  const blob = new Blob(['\ufeff', csvContent], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  
  if (link.download !== undefined) {
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', filename);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }
}