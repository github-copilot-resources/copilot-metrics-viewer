/**
 * Tests for the billing CSV parser. The fixture is a REAL 123-row CSV from
 * GitHub's async export (ghms-mfg-us-app-inno, 30-day window, captured during
 * the A.0 probe on 2026-06-26) so we lock the parser to the actual format.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseBillingCsv, parseCsvLine, BillingCsvParseError } from '../server/services/billing-csv-parser';

const FIXTURE_PATH = resolve(__dirname, 'fixtures', 'billing-credit-usage.real.csv');

describe('parseCsvLine', () => {
  it('parses an unquoted CSV line', () => {
    expect(parseCsvLine('a,b,c')).toEqual(['a', 'b', 'c']);
  });

  it('parses a quoted CSV line', () => {
    expect(parseCsvLine('"a","b","c"')).toEqual(['a', 'b', 'c']);
  });

  it('handles commas inside quoted fields', () => {
    expect(parseCsvLine('"a,b","c"')).toEqual(['a,b', 'c']);
  });

  it('handles escaped double-quotes inside quoted fields', () => {
    expect(parseCsvLine('"he said ""hi"""')).toEqual(['he said "hi"']);
  });

  it('handles empty trailing field', () => {
    expect(parseCsvLine('"a","b",')).toEqual(['a', 'b', '']);
  });

  it('handles empty leading field', () => {
    expect(parseCsvLine(',"a","b"')).toEqual(['', 'a', 'b']);
  });

  it('handles consecutive empty fields', () => {
    expect(parseCsvLine('"a","","","b"')).toEqual(['a', '', '', 'b']);
  });
});

describe('parseBillingCsv — reported token header with synthetic values', () => {
  // Header: issue #461 reporter; field meanings: GitHub billing-reports docs.
  // All values are synthetic, not a captured GitHub report. Decimals exercise
  // the existing finite-number contract, not a claim about emitted token units.
  const csv = readFileSync(resolve(__dirname, 'fixtures', 'billing-token-usage.synthetic.csv'), 'utf8');
  const [header, line] = csv.trim().split('\n') as [string, string];
  const tokens = { input: 9007199254740991, output: 123.4567891, cache_read: 0, cache_write: 789 };

  it('preserves all four raw token fields under the exact reported 21-column header', () => {
    expect(parseBillingCsv(csv)[0]).toMatchObject(tokens);
  });

  it('defaults absent legacy token fields and empty token cells to zero', () => {
    const legacyHeader = header.split(',').slice(0, 17).join(',');
    const legacyLine = line.split(',').slice(0, 17).join(',');
    const zeros = { input: 0, output: 0, cache_read: 0, cache_write: 0 };
    expect(parseBillingCsv(`${legacyHeader}\n${legacyLine}`)[0]).toMatchObject(zeros);
    expect(parseBillingCsv(`${header}\n${legacyLine},,,,`)[0]).toMatchObject(zeros);
  });

  it('maps optional fields by name after unknown extra columns and reordered tokens', () => {
    const h = header.split(',').slice(0, 17).join(',');
    const r = line.split(',').slice(0, 17).join(',');
    expect(parseBillingCsv(`${h},future,cache_write,input,other,output,cache_read\n${r},ignored,789,9007199254740991,ignored,123.4567891,0`)[0]).toMatchObject(tokens);
    expect(parseBillingCsv(`${h},output\n${r},7`)[0]).toMatchObject({
      input: 0, output: 7, cache_read: 0, cache_write: 0,
    });
  });

  it.each(['input', 'output', 'cache_read', 'cache_write'])('rejects malformed present %s values', field => {
    const cells = line.split(',');
    cells[header.split(',').indexOf(field)] = 'not-a-number';
    expect(() => parseBillingCsv(`${header}\n${cells.join(',')}`)).toThrow(`Column "${field}": cannot parse "not-a-number" as number`);
  });

  it('rejects a row missing a declared token cell rather than silently zeroing it', () => {
    expect(() => parseBillingCsv(`${header}\n${line.split(',').slice(0, 20).join(',')}`)).toThrow(BillingCsvParseError);
  });
});

describe('parseBillingCsv — synthetic edge cases', () => {
  const HEADER = '"date","username","product","sku","model","quantity","unit_type","applied_cost_per_quantity","gross_amount","discount_amount","net_amount","total_monthly_quota","organization","repository","cost_center_name","aic_quantity","aic_gross_amount"';

  it('returns [] for empty input', () => {
    expect(parseBillingCsv('')).toEqual([]);
  });

  it('returns [] for header-only input', () => {
    expect(parseBillingCsv(HEADER)).toEqual([]);
  });

  it('strips UTF-8 BOM from header', () => {
    const withBom = '\uFEFF' + HEADER;
    expect(() => parseBillingCsv(withBom)).not.toThrow();
  });

  it('maps columns by name when GitHub inserts user_id after username', () => {
    const cols = HEADER.replace(/"/g, '').split(',');
    cols.splice(2, 0, 'user_id');
    const cells = ['2026-05-27', 'octocat', '12345', 'copilot', 'copilot_ai_credit', 'gpt-4', '1', 'credits', '0.04', '0.05', '0.01', '0.04', '0', 'my-org', 'repo', 'cc', '3', '0.02'];
    const rows = parseBillingCsv(`${cols.join(',')}\n${cells.join(',')}`);
    expect(rows[0]).toMatchObject({
      username: 'octocat', product: 'copilot', sku: 'copilot_ai_credit', model: 'gpt-4',
      gross_amount: 0.05, net_amount: 0.04, organization: 'my-org', aic_quantity: 3,
    });
  });

  it('maps reordered columns by name', () => {
    const cols = HEADER.replace(/"/g, '').split(',');
    [cols[0], cols[1]] = [cols[1]!, cols[0]!];
    const cells = ['octocat', '2026-05-27', 'copilot', 'copilot_ai_credit', 'gpt-4', '1', 'credits', '0.04', '0.05', '0.01', '0.04', '0', 'my-org', 'repo', 'cc', '3', '0.02'];
    expect(parseBillingCsv(`${cols.join(',')}\n${cells.join(',')}`)[0]).toMatchObject({ date: '2026-05-27', username: 'octocat' });
  });

  it('throws if a required column is missing', () => {
    const bad = HEADER.replace('"username",', '');
    expect(() => parseBillingCsv(bad)).toThrow(/Missing required column\(s\): username/);
  });

  it('preserves empty username (un-attributed rows)', () => {
    const csv = HEADER + '\n' +
      '"2026-05-27","","copilot","copilot_ai_credit","gpt-4","1","credits","0.04","0.04","0","0.04","0","my-org","","","1","0.01"';
    const rows = parseBillingCsv(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.username).toBe('');
  });

  it('parses floating-point notation losslessly into number', () => {
    const csv = HEADER + '\n' +
      '"2026-05-27","alice","copilot","copilot_premium_request","Claude Opus 4.6","39","requests","0.04","1.5600000000000005","1.5600000000000005","0","0","ms-mfg-community","","","443.75662500000004","4.437566250000001"';
    const rows = parseBillingCsv(csv);
    expect(rows[0]!.quantity).toBe(39);
    expect(rows[0]!.gross_amount).toBeCloseTo(1.56, 6);
    expect(rows[0]!.aic_quantity).toBeCloseTo(443.756625, 4);
  });

  it('accepts any sku string without validating against an enum', () => {
    const csv = HEADER + '\n' +
      '"2026-05-27","alice","copilot","sku_that_does_not_yet_exist","gpt-5","1","credits","0.04","0.04","0","0.04","0","my-org","","","1","0.01"';
    const rows = parseBillingCsv(csv);
    expect(rows[0]!.sku).toBe('sku_that_does_not_yet_exist');
  });

  it('treats empty numeric cells as 0', () => {
    const csv = HEADER + '\n' +
      '"2026-05-27","alice","copilot","copilot_ai_credit","gpt-4","","credits","","","","","","my-org","","","",""';
    const rows = parseBillingCsv(csv);
    expect(rows[0]!.quantity).toBe(0);
    expect(rows[0]!.gross_amount).toBe(0);
    expect(rows[0]!.aic_quantity).toBe(0);
  });

  it('throws on non-numeric value in numeric column', () => {
    const csv = HEADER + '\n' +
      '"2026-05-27","alice","copilot","copilot_ai_credit","gpt-4","not-a-number","credits","0","0","0","0","0","my-org","","","0","0"';
    expect(() => parseBillingCsv(csv)).toThrow(BillingCsvParseError);
  });

  it('throws on row with too few columns', () => {
    const csv = HEADER + '\n"2026-05-27","alice","copilot"';
    expect(() => parseBillingCsv(csv)).toThrow(BillingCsvParseError);
  });

  it('tolerates trailing blank line', () => {
    const csv = HEADER + '\n' +
      '"2026-05-27","alice","copilot","copilot_ai_credit","gpt-4","1","credits","0.04","0.04","0","0.04","0","my-org","","","1","0.01"\n\n';
    expect(parseBillingCsv(csv)).toHaveLength(1);
  });
});

describe('parseBillingCsv — real GitHub fixture', () => {
  const csv = readFileSync(FIXTURE_PATH, 'utf8');
  const rows = parseBillingCsv(csv);

  it('parses every line (123 data rows in this snapshot)', () => {
    expect(rows.length).toBe(123);
  });

  it('every row has a non-empty date and product', () => {
    for (const r of rows) {
      expect(r.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(r.product).not.toBe('');
    }
  });

  it('exposes the three SKUs that appeared in this snapshot', () => {
    const skus = new Set(rows.map(r => r.sku));
    expect(skus).toContain('copilot_ai_credit');
    expect(skus).toContain('copilot_premium_request');
    expect(skus).toContain('coding_agent_ai_credit');
  });

  it('all rows have non-empty username (this snapshot has 100% attribution)', () => {
    const blank = rows.filter(r => r.username === '');
    expect(blank).toEqual([]);
  });

  it('aggregate aic_gross_amount across all rows is non-zero and finite', () => {
    const sum = rows.reduce((acc, r) => acc + r.aic_gross_amount, 0);
    expect(sum).toBeGreaterThan(0);
    expect(Number.isFinite(sum)).toBe(true);
  });
});
