/**
 * Import and export.
 *
 * Imported files are untrusted input. Nothing reaches the store until it has
 * been through `normalizeState` (JSON) or per-row validation plus a preview
 * the user has explicitly confirmed (CSV).
 */

import { getState } from './store.js';
import { normalizeImportedBackup } from './schema.js';
import { getCategory } from './categories.js';
import { getAccount, defaultAccountId } from './accounts.js';
import { APP_NAME, SCHEMA_VERSION, TX_TYPES, CURRENCIES } from './config.js';
import {
  uid,
  parseAmount,
  isValidISODate,
  normalizeText,
  todayISO,
  pad2,
  deepClone
} from './utils.js';

/* ============================================================
   CSV parsing
   ============================================================ */

/** Delimiters we will guess between, most likely first. */
const DELIMITERS = [',', ';', '\t'];

export function detectDelimiter(text) {
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  let best = ',';
  let bestCount = 0;
  for (const delimiter of DELIMITERS) {
    // Count only separators outside quotes.
    let count = 0;
    let inQuotes = false;
    for (let i = 0; i < firstLine.length; i += 1) {
      const char = firstLine[i];
      if (char === '"') inQuotes = !inQuotes;
      else if (char === delimiter && !inQuotes) count += 1;
    }
    if (count > bestCount) {
      bestCount = count;
      best = delimiter;
    }
  }
  return best;
}

/**
 * RFC 4180 style parser: handles quoted fields, escaped quotes (`""`),
 * embedded delimiters and newlines, and both CRLF and LF line endings.
 *
 * @returns {string[][]} rows of raw cell strings
 */
export function parseCSV(text, delimiter = null) {
  const source = typeof text === 'string' ? text.replace(/^﻿/, '') : '';
  if (!source.trim()) return [];

  const sep = delimiter || detectDelimiter(source);
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];

    if (inQuotes) {
      if (char === '"') {
        if (source[i + 1] === '"') { cell += '"'; i += 1; }
        else inQuotes = false;
      } else {
        cell += char;
      }
      continue;
    }

    if (char === '"') { inQuotes = true; continue; }

    if (char === sep) { row.push(cell); cell = ''; continue; }

    if (char === '\r') continue;

    if (char === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      continue;
    }

    cell += char;
  }

  row.push(cell);
  rows.push(row);

  // Drop trailing blank lines produced by a final newline.
  return rows.filter((entry) => entry.length > 1 || (entry[0] || '').trim() !== '');
}

function escapeCSVCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCSV(rows) {
  return rows.map((row) => row.map(escapeCSVCell).join(',')).join('\r\n');
}

/* ============================================================
   Header mapping
   ============================================================ */

/** Accepted spellings for each column we care about. */
const HEADER_ALIASES = {
  date: ['date', 'transaction date', 'posted date', 'booking date', 'tarix'],
  title: ['title', 'description', 'merchant', 'name', 'payee', 'details', 'reference'],
  amount: ['amount', 'value', 'sum', 'total', 'mebleg', 'məbləğ'],
  type: ['type', 'direction', 'kind', 'transaction type'],
  category: ['category', 'categories', 'kateqoriya'],
  account: ['account', 'account name', 'hesab'],
  currency: ['currency', 'ccy', 'valyuta'],
  notes: ['notes', 'note', 'memo', 'comment', 'qeyd']
};

export const REQUIRED_COLUMNS = ['date', 'title', 'amount'];

/**
 * Maps a header row onto our field names.
 * @returns {{mapping: Record<string, number>, missing: string[], unknown: string[]}}
 */
export function mapHeaders(headerRow) {
  const mapping = {};
  const unknown = [];

  headerRow.forEach((rawHeader, index) => {
    const header = normalizeText(rawHeader);
    if (!header) return;
    let matched = null;
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (aliases.includes(header)) { matched = field; break; }
    }
    if (matched && mapping[matched] === undefined) mapping[matched] = index;
    else if (!matched) unknown.push(rawHeader.trim());
  });

  const missing = REQUIRED_COLUMNS.filter((field) => mapping[field] === undefined);
  return { mapping, missing, unknown };
}

/* ============================================================
   Date parsing for imports
   ============================================================ */

/**
 * Accepts ISO, `DD/MM/YYYY`, `MM/DD/YYYY` and `DD.MM.YYYY`.
 * Ambiguous day/month pairs are read as day-first, matching the majority of
 * non-US bank exports; unambiguous ones (13+) resolve themselves.
 */
export function parseImportDate(value, dateOrder = 'day-first') {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) return null;
  if (isValidISODate(text)) return text;

  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(text);
  if (iso) {
    const candidate = `${iso[1]}-${pad2(iso[2])}-${pad2(iso[3])}`;
    return isValidISODate(candidate) ? candidate : null;
  }

  const parts = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(text);
  if (!parts) return null;

  let [, first, second, year] = parts;
  let day = Number(first);
  let month = Number(second);

  // A value above 12 in the first slot can only be a day; above 12 in the
  // second slot means the file is month-first.
  if (day <= 12 && (month > 12 || (month <= 12 && dateOrder === 'month-first'))) { const swap = day; day = month; month = swap; }

  if (year.length === 2) year = String(2000 + Number(year));

  const candidate = `${year}-${pad2(month)}-${pad2(day)}`;
  return isValidISODate(candidate) ? candidate : null;
}

/* ============================================================
   CSV import preview
   ============================================================ */

function resolveCategoryByName(state, name, type) {
  const needle = normalizeText(name);
  if (needle) {
    const match = state.categories.find((category) => normalizeText(category.name) === needle);
    if (match) return { id: match.id, matched: true, name: match.name };
  }
  const fallbackId = type === 'income' ? 'cat-other-income' : 'cat-other';
  const fallback = state.categories.find((category) => category.id === fallbackId)
    || state.categories.find((category) => category.kind === type)
    || state.categories[0];
  return { id: fallback ? fallback.id : '', matched: false, name: fallback ? fallback.name : 'Other' };
}

function resolveAccountByName(state, name) {
  const needle = normalizeText(name);
  if (needle) {
    const match = state.accounts.find((account) => normalizeText(account.name) === needle);
    if (match) return { id: match.id, matched: true, name: match.name };
  }
  const fallbackId = defaultAccountId(state);
  return { id: fallbackId, matched: false, name: getAccount(state, fallbackId).name };
}

function keyForDuplicate(date, amount, title) {
  return `${date}|${amount.toFixed(2)}|${normalizeText(title)}`;
}

/**
 * Validates a parsed CSV without touching the store.
 *
 * @returns {{
 *   ok: boolean, error: string|null, headers: string[], unknown: string[],
 *   rows: Array, validCount: number, invalidCount: number, duplicateCount: number,
 *   unmatchedCategories: string[]
 * }}
 */
export function buildImportPreview(text, { state = getState(), maxRows = 5000, columnMapping = null, dateOrder = 'day-first' } = {}) {
  const table = parseCSV(text);

  if (!table.length) {
    return { ok: false, error: 'That file is empty.', headers: [], unknown: [], rows: [], validCount: 0, invalidCount: 0, duplicateCount: 0, unmatchedCategories: [] };
  }

  const [headerRow, ...bodyRows] = table;
  const auto = mapHeaders(headerRow);
  const mapping = columnMapping === null ? auto.mapping : Object.fromEntries(Object.entries(columnMapping).filter(([key,index])=>Object.hasOwn(HEADER_ALIASES,key)&&Number.isInteger(index)&&index>=0&&index<headerRow.length));
  const missing = REQUIRED_COLUMNS.filter(field=>mapping[field]===undefined);
  const unknown = headerRow.filter((header,index)=>!Object.values(mapping).includes(index));
  if (new Set(Object.values(mapping)).size !== Object.keys(mapping).length) return {ok:false,error:'Each CSV column may be mapped only once.',headers:headerRow,rows:[]};

  if (missing.length) {
    return {
      ok: false,
      error: `The file needs ${missing.join(', ')} ${missing.length === 1 ? 'column' : 'columns'}. `
        + `Found: ${headerRow.filter(Boolean).join(', ') || 'nothing usable'}.`,
      headers: headerRow,
      unknown,
      rows: [],
      validCount: 0,
      invalidCount: 0,
      duplicateCount: 0,
      unmatchedCategories: []
    };
  }

  if (!bodyRows.length) {
    return { ok: false, error: 'The file has headers but no rows.', headers: headerRow, unknown, rows: [], validCount: 0, invalidCount: 0, duplicateCount: 0, unmatchedCategories: [] };
  }

  const existingKeys = new Set(
    state.transactions.map((tx) => keyForDuplicate(tx.date, tx.amount, tx.title))
  );
  const seenInFile = new Set();
  const unmatchedCategories = new Set();

  const cell = (row, field) => {
    const index = mapping[field];
    return index === undefined ? '' : (row[index] || '').trim();
  };

  const rows = [];
  let validCount = 0;
  let invalidCount = 0;
  let duplicateCount = 0;
  const limit = Math.min(bodyRows.length, maxRows);

  for (let i = 0; i < limit; i += 1) {
    const raw = bodyRows[i];
    const lineNumber = i + 2; // account for the header line

    // Skip rows that are entirely blank rather than reporting them as errors.
    if (raw.every((value) => !String(value).trim())) continue;

    const reasons = [];

    const date = parseImportDate(cell(raw, 'date'), dateOrder);
    if (!date) reasons.push('unreadable date');

    const title = cell(raw, 'title').slice(0, 120);
    if (!title) reasons.push('missing description');

    const rawAmount = cell(raw, 'amount');
    const amount = parseAmount(rawAmount);
    if (amount === null) reasons.push('unreadable amount');
    else if (amount === 0) reasons.push('amount is zero');

    // Type comes from an explicit column when present, otherwise from the sign.
    const typeText = normalizeText(cell(raw, 'type'));
    let type;
    if (typeText) {
      if (['income', 'credit', 'in', 'deposit', 'gelir'].includes(typeText)) type = 'income';
      else if (['expense', 'debit', 'out', 'withdrawal', 'xerc'].includes(typeText)) type = 'expense';
      else reasons.push(`unknown type "${cell(raw, 'type')}"`);
    } else if (amount !== null) {
      type = amount < 0 ? 'expense' : 'income';
    }
    if (type && !TX_TYPES.includes(type)) reasons.push('unknown type');

    const currencyText = cell(raw, 'currency').toUpperCase();
    const currency = CURRENCIES[currencyText] ? currencyText : state.preferences.currency;

    let parsed = null;
    let duplicate = false;

    if (!reasons.length) {
      const magnitude = Math.abs(amount);
      const categoryText = cell(raw, 'category');
      const category = resolveCategoryByName(state, categoryText, type);
      if (categoryText && !category.matched) unmatchedCategories.add(categoryText);

      const account = resolveAccountByName(state, cell(raw, 'account'));

      const key = keyForDuplicate(date, magnitude, title);
      duplicate = existingKeys.has(key) || seenInFile.has(key);
      if (duplicate) duplicateCount += 1;
      seenInFile.add(key);

      parsed = {
        id: uid('tx'),
        type,
        title,
        amount: magnitude,
        currency,
        categoryId: category.id,
        categoryName: category.name,
        accountId: account.id,
        accountName: account.name,
        date,
        notes: cell(raw, 'notes').slice(0, 500),
        recurringId: null
      };
      validCount += 1;
    } else {
      invalidCount += 1;
    }

    rows.push({
      line: lineNumber,
      raw,
      valid: reasons.length === 0,
      reason: reasons.join('; '),
      duplicate,
      parsed
    });
  }

  return {
    ok: true,
    error: null,
    headers: headerRow,
    unknown,
    rows,
    validCount,
    invalidCount,
    duplicateCount,
    truncated: bodyRows.length > limit,
    totalRows: bodyRows.length,
    unmatchedCategories: [...unmatchedCategories]
  };
}

/**
 * Turns confirmed preview rows into transaction records.
 * @param {{skipDuplicates?: boolean}} [options]
 */
export function previewToTransactions(preview, { skipDuplicates = true } = {}) {
  const now = new Date().toISOString();
  return preview.rows
    .filter((row) => row.valid && (!skipDuplicates || !row.duplicate))
    .map((row) => ({
      id: row.parsed.id,
      type: row.parsed.type,
      title: row.parsed.title,
      amount: row.parsed.amount,
      currency: row.parsed.currency,
      categoryId: row.parsed.categoryId,
      accountId: row.parsed.accountId,
      date: row.parsed.date,
      notes: row.parsed.notes,
      recurringId: null,
      createdAt: now,
      updatedAt: now
    }));
}

/* ============================================================
   Export
   ============================================================ */

export const CSV_COLUMNS = ['Date', 'Title', 'Type', 'Amount', 'Currency', 'Category', 'Account', 'Notes'];

// Spreadsheet applications may execute user-controlled text as formulas.
export function spreadsheetSafeText(value) {
  const text = String(value ?? '');
  return /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(text) ? "'" + text : text;
}

export function transactionsToCSV(state, transactions = state.transactions) {
  const rows = [CSV_COLUMNS];
  for (const tx of transactions) {
    rows.push([
      tx.date,
      spreadsheetSafeText(tx.title),
      tx.type,
      // Signed so the file round-trips even without the Type column.
      (tx.type === 'expense' ? -tx.amount : tx.amount).toFixed(2),
      tx.currency,
      spreadsheetSafeText(getCategory(state, tx.categoryId).name),
      spreadsheetSafeText(getAccount(state, tx.accountId).name),
      spreadsheetSafeText(tx.notes || '')
    ]);
  }
  return toCSV(rows);
}

/** Full backup envelope: metadata plus the raw state. */
export function buildBackup(state) {
  return {
    app: APP_NAME,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    data: deepClone(state)
  };
}

/**
 * Reads a JSON backup.
 * @returns {{ok: boolean, error?: string, state?: object, report?: object}}
 */
export function readBackup(text) {
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    return { ok: false, error: 'That file is not valid JSON.' };
  }

  if (!payload || typeof payload !== 'object') {
    return { ok: false, error: 'That file does not contain Finora data.' };
  }

  const { state, report } = normalizeImportedBackup(payload);

  const isEmpty = !state.transactions.length && !state.budgets.length
    && !state.goals.length && !state.recurringItems.length && !(state.transfers || []).length && !(state.debts || []).length;
  if (isEmpty && report.dropped > 0) {
    return { ok: false, error: 'Nothing in that file could be read as Finora data.' };
  }

  return { ok: true, state, report };
}

/* ============================================================
   File helpers
   ============================================================ */

export function downloadFile(filename, contents, mimeType) {
  const blob = new Blob([contents], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Give the browser a moment to start the download before revoking.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportFilename(extension) {
  return `finora-${todayISO()}.${extension}`;
}

export function readFileAsText(file, { maxBytes = 10 * 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('No file selected.'));
      return;
    }
    if (file.size > maxBytes) {
      reject(new Error(`That file is larger than ${Math.round(maxBytes / 1024 / 1024)} MB.`));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('The file could not be read.'));
    reader.readAsText(file);
  });
}
