import { describe, test, expect } from './harness.js';
import { normalizeState, createEmptyState } from '../js/schema.js';
import {
  parseCSV, detectDelimiter, toCSV, mapHeaders, parseImportDate, spreadsheetSafeText,
  buildImportPreview, previewToTransactions, transactionsToCSV,
  buildBackup, readBackup
} from '../js/import-export.js';
import { parseHash, buildHash } from '../js/router.js';

function stateWith(transactions = []) {
  const { state } = normalizeState({ ...createEmptyState(), transactions });
  return state;
}

/* ============================================================
   CSV parsing
   ============================================================ */

describe('CSV parsing', () => {
  test('parses a simple table', () => {
    const rows = parseCSV('a,b,c\n1,2,3');
    expect(rows).toEqual([['a', 'b', 'c'], ['1', '2', '3']]);
  });

  test('handles CRLF line endings', () => {
    expect(parseCSV('a,b\r\n1,2')).toEqual([['a', 'b'], ['1', '2']]);
  });

  test('respects quoted fields containing the delimiter', () => {
    const rows = parseCSV('date,title\n2024-05-01,"Shop, the big one"');
    expect(rows[1][1]).toBe('Shop, the big one');
  });

  test('unescapes doubled quotes', () => {
    expect(parseCSV('a\n"say ""hi"""')[1][0]).toBe('say "hi"');
  });

  test('keeps newlines inside quoted fields', () => {
    const rows = parseCSV('a,b\n"line one\nline two",x');
    expect(rows).toHaveLength(2);
    expect(rows[1][0]).toContain('line one');
    expect(rows[1][0]).toContain('line two');
  });

  test('strips a UTF-8 byte order mark', () => {
    const rows = parseCSV('﻿date,title\n2024-05-01,Rent');
    expect(rows[0][0]).toBe('date');
  });

  test('detects semicolon and tab delimiters', () => {
    expect(detectDelimiter('a;b;c')).toBe(';');
    expect(detectDelimiter('a\tb\tc')).toBe('\t');
    expect(detectDelimiter('a,b,c')).toBe(',');
    expect(parseCSV('a;b\n1;2')).toEqual([['a', 'b'], ['1', '2']]);
  });

  test('an empty input yields no rows', () => {
    expect(parseCSV('')).toHaveLength(0);
    expect(parseCSV('   ')).toHaveLength(0);
  });

  test('a trailing newline does not create a blank row', () => {
    expect(parseCSV('a,b\n1,2\n')).toHaveLength(2);
  });

  test('serialising quotes only what needs it', () => {
    expect(toCSV([['plain', 'has,comma', 'has"quote']]))
      .toBe('plain,"has,comma","has""quote"');
  });

  test('a value round-trips through serialise and parse', () => {
    const original = [['Date', 'Title'], ['2024-05-01', 'Shop, "The" one\nsecond line']];
    expect(parseCSV(toCSV(original))).toEqual(original);
  });
});

/* ============================================================
   Header mapping
   ============================================================ */

describe('CSV header mapping', () => {
  test('recognises common spellings', () => {
    const { mapping, missing } = mapHeaders(['Date', 'Description', 'Amount', 'Category']);
    expect(missing).toHaveLength(0);
    expect(mapping.title).toBe(1);
    expect(mapping.category).toBe(3);
  });

  test('is case and spacing insensitive', () => {
    const { missing } = mapHeaders(['  TRANSACTION DATE ', 'Merchant', 'VALUE']);
    expect(missing).toHaveLength(0);
  });

  test('reports the columns it cannot do without', () => {
    const { missing } = mapHeaders(['Date', 'Notes']);
    expect(missing.sort().join()).toBe('amount,title');
  });

  test('collects headers it does not understand', () => {
    const { unknown } = mapHeaders(['Date', 'Title', 'Amount', 'Balance']);
    expect(unknown).toEqual(['Balance']);
  });
});

/* ============================================================
   Import date parsing
   ============================================================ */

describe('import date parsing', () => {
  test('accepts ISO dates unchanged', () => {
    expect(parseImportDate('2024-05-01')).toBe('2024-05-01');
  });

  test('accepts day-first slash and dot formats', () => {
    expect(parseImportDate('01/05/2024')).toBe('2024-05-01');
    expect(parseImportDate('01.05.2024')).toBe('2024-05-01');
  });

  test('resolves month-first files when the day is unambiguous', () => {
    expect(parseImportDate('05/17/2024')).toBe('2024-05-17');
  });

  test('expands two-digit years', () => {
    expect(parseImportDate('01/05/24')).toBe('2024-05-01');
  });

  test('rejects impossible and unreadable dates', () => {
    expect(parseImportDate('31/02/2024')).toBeNull();
    expect(parseImportDate('yesterday')).toBeNull();
    expect(parseImportDate('')).toBeNull();
  });
});

/* ============================================================
   Import preview
   ============================================================ */

describe('CSV import preview', () => {
  const state = stateWith([]);

  test('refuses a file without the required columns', () => {
    const preview = buildImportPreview('Foo,Bar\n1,2', { state });
    expect(preview.ok).toBeFalsy();
    expect(preview.error).toContain('amount');
  });

  test('refuses an empty file', () => {
    expect(buildImportPreview('', { state }).ok).toBeFalsy();
  });

  test('refuses a headers-only file', () => {
    const preview = buildImportPreview('Date,Title,Amount', { state });
    expect(preview.ok).toBeFalsy();
    expect(preview.error).toContain('no rows');
  });

  test('counts valid and invalid rows separately', () => {
    const csv = [
      'Date,Title,Amount,Type',
      '2024-05-01,Rent,-1450,expense',
      '2024-05-02,Salary,4000,income',
      'not-a-date,Broken,10,expense',
      '2024-05-04,,25,expense',
      '2024-05-05,No amount,abc,expense'
    ].join('\n');

    const preview = buildImportPreview(csv, { state });
    expect(preview.ok).toBeTruthy();
    expect(preview.validCount).toBe(2);
    expect(preview.invalidCount).toBe(3);
  });

  test('every rejected row explains itself', () => {
    const preview = buildImportPreview('Date,Title,Amount\nnot-a-date,X,10', { state });
    expect(preview.rows[0].reason).toContain('unreadable date');
  });

  test('infers the type from the sign when there is no type column', () => {
    const preview = buildImportPreview('Date,Title,Amount\n2024-05-01,Rent,-1450\n2024-05-02,Pay,4000', { state });
    expect(preview.rows[0].parsed.type).toBe('expense');
    expect(preview.rows[1].parsed.type).toBe('income');
    expect(preview.rows[0].parsed.amount).toBe(1450);
  });

  test('rejects a type it does not recognise rather than guessing', () => {
    const preview = buildImportPreview('Date,Title,Amount,Type\n2024-05-01,X,10,transfer', { state });
    expect(preview.validCount).toBe(0);
    expect(preview.rows[0].reason).toContain('unknown type');
  });

  test('flags rows that duplicate existing transactions', () => {
    const existing = stateWith([{
      id: 't1', type: 'expense', title: 'Rent', amount: 1450, currency: 'USD',
      categoryId: 'cat-rent', accountId: 'acc-current', date: '2024-05-01'
    }]);
    const preview = buildImportPreview('Date,Title,Amount\n2024-05-01,Rent,-1450', { state: existing });
    expect(preview.duplicateCount).toBe(1);
    expect(preview.rows[0].duplicate).toBeTruthy();
  });

  test('flags duplicates within the file itself', () => {
    const preview = buildImportPreview(
      'Date,Title,Amount\n2024-05-01,Rent,-1450\n2024-05-01,Rent,-1450',
      { state }
    );
    expect(preview.duplicateCount).toBe(1);
  });

  test('maps known category names and reports unknown ones', () => {
    const preview = buildImportPreview(
      'Date,Title,Amount,Category\n2024-05-01,Shop,-10,Groceries\n2024-05-02,Thing,-10,Widgets',
      { state }
    );
    expect(preview.rows[0].parsed.categoryId).toBe('cat-groceries');
    expect(preview.rows[1].parsed.categoryId).toBe('cat-other');
    expect(preview.unmatchedCategories).toEqual(['Widgets']);
  });

  test('blank lines are skipped, not reported as errors', () => {
    const preview = buildImportPreview('Date,Title,Amount\n\n2024-05-01,Rent,-10\n\n', { state });
    expect(preview.validCount).toBe(1);
    expect(preview.invalidCount).toBe(0);
  });

  test('nothing is committed until the preview is converted', () => {
    const preview = buildImportPreview('Date,Title,Amount\n2024-05-01,Rent,-10', { state });
    expect(state.transactions).toHaveLength(0);
    expect(previewToTransactions(preview)).toHaveLength(1);
  });

  test('duplicates can be skipped or kept on import', () => {
    const preview = buildImportPreview(
      'Date,Title,Amount\n2024-05-01,Rent,-1450\n2024-05-01,Rent,-1450',
      { state }
    );
    expect(previewToTransactions(preview, { skipDuplicates: true })).toHaveLength(1);
    expect(previewToTransactions(preview, { skipDuplicates: false })).toHaveLength(2);
  });

  test('imported records are complete and valid', () => {
    const preview = buildImportPreview('Date,Title,Amount\n2024-05-01,Rent,-1450', { state });
    const [record] = previewToTransactions(preview);
    expect(record.date).toBe('2024-05-01');
    expect(record.amount).toBe(1450);
    expect(record.type).toBe('expense');
    expect(record.currency).toBe('USD');
    expect(typeof record.id).toBe('string');
  });

  test('a large file is capped and says so', () => {
    const lines = ['Date,Title,Amount'];
    for (let i = 0; i < 60; i += 1) lines.push(`2024-05-01,Row ${i},-${i + 1}`);
    const preview = buildImportPreview(lines.join('\n'), { state, maxRows: 25 });
    expect(preview.truncated).toBeTruthy();
    expect(preview.totalRows).toBe(60);
    expect(preview.rows).toHaveLength(25);
  });
});

/* ============================================================
   Export
   ============================================================ */

describe('CSV export', () => {
  const state = stateWith([{
    id: 't1', type: 'expense', title: 'Shop, the "big" one', amount: 62.4, currency: 'USD',
    categoryId: 'cat-groceries', accountId: 'acc-current', date: '2024-05-08', notes: 'weekly'
  }]);

  test('writes the documented header row', () => {
    const rows = parseCSV(transactionsToCSV(state));
    expect(rows[0]).toEqual(['Date', 'Title', 'Type', 'Amount', 'Currency', 'Category', 'Account', 'Notes']);
  });

  test('expenses are exported with a negative sign', () => {
    const rows = parseCSV(transactionsToCSV(state));
    expect(rows[1][3]).toBe('-62.40');
  });

  test('titles containing commas and quotes survive a round trip', () => {
    const rows = parseCSV(transactionsToCSV(state));
    expect(rows[1][1]).toBe('Shop, the "big" one');
  });

  test('an export can be re-imported and match', () => {
    const preview = buildImportPreview(transactionsToCSV(state), { state: stateWith([]) });
    expect(preview.validCount).toBe(1);
    expect(preview.rows[0].parsed.amount).toBe(62.4);
    expect(preview.rows[0].parsed.type).toBe('expense');
    expect(preview.rows[0].parsed.categoryId).toBe('cat-groceries');
  });
});

/* ============================================================
   JSON backup
   ============================================================ */

describe('JSON backup', () => {
  const state = stateWith([{
    id: 't1', type: 'expense', title: 'Rent', amount: 1450, currency: 'USD',
    categoryId: 'cat-rent', accountId: 'acc-current', date: '2024-05-03'
  }]);

  test('a backup round-trips', () => {
    const result = readBackup(JSON.stringify(buildBackup(state)));
    expect(result.ok).toBeTruthy();
    expect(result.state.transactions).toHaveLength(1);
    expect(result.state.transactions[0].title).toBe('Rent');
  });

  test('malformed JSON is rejected with a readable message', () => {
    const result = readBackup('{ not json');
    expect(result.ok).toBeFalsy();
    expect(result.error).toContain('not valid JSON');
  });

  test('JSON that is not Finora data is rejected', () => {
    expect(readBackup('"just a string"').ok).toBeFalsy();
    expect(readBackup('null').ok).toBeFalsy();
  });

  test('a bare state object without the envelope still loads', () => {
    const result = readBackup(JSON.stringify(state));
    expect(result.ok).toBeTruthy();
    expect(result.state.transactions).toHaveLength(1);
  });

  test('a backup with broken records is repaired and reported', () => {
    const backup = buildBackup(state);
    backup.data.transactions.push({ id: 'bad', amount: 'nonsense' });
    backup.data.transactions.push({ id: 't1', title: 'Clashing id', amount: 20, date: '2024-05-04', categoryId: 'cat-rent', accountId: 'acc-current' });

    const result = readBackup(JSON.stringify(backup));
    expect(result.ok).toBeTruthy();
    expect(result.state.transactions).toHaveLength(2);
    expect(result.report.dropped).toBe(1);
    expect(result.report.repaired).toBeGreaterThan(0);
  });
});

/* ============================================================
   Routing
   ============================================================ */

describe('routing', () => {
  test('parses a bare hash into the default route', () => {
    expect(parseHash('').path).toBe('/');
    expect(parseHash('#').path).toBe('/');
    expect(parseHash('#/').path).toBe('/');
  });

  test('parses every known route', () => {
    for (const route of ['/transactions', '/budgets', '/recurring', '/goals', '/analytics', '/settings']) {
      expect(parseHash(`#${route}`).path).toBe(route);
    }
  });

  test('an unknown route falls back to the overview', () => {
    expect(parseHash('#/nowhere').path).toBe('/');
    expect(parseHash('#/../etc/passwd').path).toBe('/');
  });

  test('tolerates a missing leading slash and a trailing one', () => {
    expect(parseHash('#transactions').path).toBe('/transactions');
    expect(parseHash('#/transactions/').path).toBe('/transactions');
  });

  test('reads the query string', () => {
    const { path, query } = parseHash('#/transactions?q=rent&type=expense');
    expect(path).toBe('/transactions');
    expect(query.q).toBe('rent');
    expect(query.type).toBe('expense');
  });

  test('decodes encoded query values', () => {
    expect(parseHash('#/transactions?q=caf%C3%A9%20shop').query.q).toBe('café shop');
  });

  test('builds a hash, dropping empty values', () => {
    expect(buildHash('/transactions', { q: 'rent', type: '' })).toBe('#/transactions?q=rent');
    expect(buildHash('/budgets')).toBe('#/budgets');
    expect(buildHash('/', { q: null, page: undefined })).toBe('#/');
  });

  test('build and parse are inverses', () => {
    const query = { q: 'a & b', type: 'expense' };
    const parsed = parseHash(buildHash('/transactions', query));
    expect(parsed.query.q).toBe('a & b');
    expect(parsed.query.type).toBe('expense');
  });
});

describe('spreadsheet export safety', () => {
  test('formula-like text is neutralised without changing ordinary text', () => {
    expect(spreadsheetSafeText('=1+1')).toBe("'=1+1");
    expect(spreadsheetSafeText('  @SUM(1)')).toBe("'  @SUM(1)");
    expect(spreadsheetSafeText('Groceries')).toBe('Groceries');
  });
});

describe('custom CSV mapping',()=>{
  test('maps arbitrary headers with explicit date order',()=>{
    const result=buildImportPreview('When,Merchant name,Value\n03/04/2026,Shop,-12',{state:createEmptyState(),columnMapping:{date:0,title:1,amount:2},dateOrder:'month-first'});
    expect(result.ok).toBe(true);
    expect(result.rows[0].parsed.date).toBe('2026-03-04');
    expect(result.rows[0].parsed.amount).toBe(12);
  });
  test('duplicate column mappings are refused',()=>{
    expect(buildImportPreview('A,B\n2026-01-01,1',{state:createEmptyState(),columnMapping:{date:0,title:1,amount:1}}).ok).toBe(false);
  });
});
