/**
 * Pure helpers: ids, numbers, money formatting, dates, text search.
 * No DOM, no state, no side effects — everything here is unit-testable.
 *
 * Date convention: dates are stored as plain `YYYY-MM-DD` strings and
 * parsed into *local* time. Using `new Date('2024-03-01')` would parse as
 * UTC midnight and shift a day backwards west of Greenwich, so we never do.
 */

import { locale } from './i18n.js';
import { CURRENCIES } from './config.js';

/* ============================================================
   Identifiers
   ============================================================ */

let idCounter = 0;

/** Collision-resistant local id. Not a UUID; unique within one browser. */
export function uid(prefix = 'id') {
  idCounter = (idCounter + 1) % 100000;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}${idCounter.toString(36)}${rand}`;
}

/* ============================================================
   Types and numbers
   ============================================================ */

export function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Rounds to 2 decimals without the classic 1.005 float surprise. */
export function roundMoney(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Integer minor units for the currently supported two-decimal currencies. */
export function toMinor(value) {
  if (!Number.isFinite(value)) return 0n;
  const n=Math.round(roundMoney(value)*100);
  if(!Number.isSafeInteger(n))throw new RangeError('Money value exceeds safe minor-unit range.');
  return BigInt(n);
}
export function fromMinor(value) {
  const n=Number(value);
  if(!Number.isSafeInteger(n))throw new RangeError('Money total exceeds safe minor-unit range.');
  return n/100;
}

export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

export function sum(list, pick = (x) => x) {
  let total = 0;
  for (const item of list) total += pick(item) || 0;
  return roundMoney(total);
}

/** Division that returns `fallback` instead of Infinity/NaN. */
export function safeDivide(numerator, denominator, fallback = 0) {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return fallback;
  }
  const result = numerator / denominator;
  return Number.isFinite(result) ? result : fallback;
}

/**
 * Parses user or CSV input into a positive-or-negative number.
 * Accepts "1,234.56", "1 234,56", "$12.00", "(45.00)" and "-45".
 * Returns null when the text is not a usable number.
 */
export function parseAmount(input) {
  if (isFiniteNumber(input)) return roundMoney(input);
  if (typeof input !== 'string') return null;

  let text = input.trim();
  if (!text) return null;

  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }

  // Strip everything that cannot be part of a number.
  text = text.replace(/[^\d.,\-+]/g, '');
  if (text.startsWith('-')) negative = true;
  text = text.replace(/[+\-]/g, '');
  if (!text) return null;

  const lastComma = text.lastIndexOf(',');
  const lastDot = text.lastIndexOf('.');

  if (lastComma > -1 && lastDot > -1) {
    // Whichever separator comes last is the decimal separator.
    const decimalSep = lastComma > lastDot ? ',' : '.';
    const groupSep = decimalSep === ',' ? '.' : ',';
    text = text.split(groupSep).join('');
    text = text.replace(decimalSep, '.');
  } else if (lastComma > -1) {
    // A single comma: decimal separator unless it looks like grouping (1,234).
    const tail = text.length - lastComma - 1;
    text = tail === 3 && text.length > 4 ? text.split(',').join('') : text.replace(',', '.');
  }

  const value = Number(text);
  if (!Number.isFinite(value)) return null;
  return roundMoney(negative ? -value : value);
}

/* ============================================================
   Money formatting
   ============================================================ */

const formatterCache = new Map();

function getFormatter(currency, options) {
  const code = CURRENCIES[currency] ? currency : 'USD';
  const locale = CURRENCIES[code].locale;
  const key = `${locale}|${code}|${JSON.stringify(options)}`;
  if (!formatterCache.has(key)) {
    formatterCache.set(key, new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code,
      ...options
    }));
  }
  return formatterCache.get(key);
}

/**
 * Formats an amount using Intl. Symbols and placement come from the locale
 * data — never concatenated by hand.
 */
export function formatMoney(amount, currency = 'USD', { decimals = 2, signed = false } = {}) {
  const value = Number.isFinite(amount) ? amount : 0;
  const formatter = getFormatter(currency, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    ...(signed ? { signDisplay: 'exceptZero' } : {})
  });
  return formatter.format(value);
}

/** Compact form for axis labels and tight tiles: $12.4K, €1.1M. */
export function formatMoneyCompact(amount, currency = 'USD') {
  const value = Number.isFinite(amount) ? amount : 0;
  if (Math.abs(value) < 1000) return formatMoney(value, currency, { decimals: 0 });
  const formatter = getFormatter(currency, {
    notation: 'compact',
    maximumFractionDigits: 1
  });
  return formatter.format(value);
}

export function formatNumber(value, decimals = 0) {
  const number = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat(locale(), {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  }).format(number);
}

/** `ratio` is a fraction: 0.615 -> "61.5%". */
export function formatPercent(ratio, decimals = 1) {
  const value = Number.isFinite(ratio) ? ratio : 0;
  return new Intl.NumberFormat(locale(), {
    style: 'percent',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  }).format(value);
}

/* ============================================================
   Dates
   ============================================================ */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function pad2(value) {
  return String(value).padStart(2, '0');
}

/** True only for a real calendar date in `YYYY-MM-DD` form. */
export function isValidISODate(value) {
  if (typeof value !== 'string') return false;
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

/** `YYYY-MM-DD` -> local Date, or null. */
export function parseISODate(value) {
  if (!isValidISODate(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function toISODate(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function todayISO() {
  return toISODate(new Date());
}

/** `YYYY-MM-DD` or Date -> `YYYY-MM`. */
export function monthKey(value) {
  if (value instanceof Date) return `${value.getFullYear()}-${pad2(value.getMonth() + 1)}`;
  if (typeof value === 'string' && /^\d{4}-\d{2}/.test(value)) return value.slice(0, 7);
  return '';
}

export function isValidMonthKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}$/.test(value)) return false;
  const month = Number(value.slice(5, 7));
  return month >= 1 && month <= 12;
}

export function currentMonthKey() {
  return monthKey(new Date());
}

/** Shifts a `YYYY-MM` key by whole months. */
export function addMonths(key, delta) {
  if (!isValidMonthKey(key)) return key;
  const year = Number(key.slice(0, 4));
  const month = Number(key.slice(5, 7));
  const date = new Date(year, month - 1 + delta, 1);
  return monthKey(date);
}

export function addDays(iso, delta) {
  const date = parseISODate(iso);
  if (!date) return iso;
  date.setDate(date.getDate() + delta);
  return toISODate(date);
}

/** Number of whole days from `fromISO` to `toISO`. Negative if in the past. */
export function daysBetween(fromISO, toISO) {
  const a = parseISODate(fromISO);
  const b = parseISODate(toISO);
  if (!a || !b) return 0;
  const msPerDay = 86400000;
  return Math.round((b.getTime() - a.getTime()) / msPerDay);
}

/**
 * The date range covered by a financial month.
 * `startDay` of 1 gives the calendar month; 25 gives 25 Feb → 24 Mar for "2024-03".
 * Both bounds are inclusive.
 */
export function monthRange(key, startDay = 1) {
  if (!isValidMonthKey(key)) return { start: '', end: '' };
  const year = Number(key.slice(0, 4));
  const month = Number(key.slice(5, 7));
  const day = clamp(Math.trunc(startDay) || 1, 1, 28);

  if (day === 1) {
    const start = new Date(year, month - 1, 1);
    const end = new Date(year, month, 0);
    return { start: toISODate(start), end: toISODate(end) };
  }
  const start = new Date(year, month - 2, day);
  const end = new Date(year, month - 1, day - 1);
  return { start: toISODate(start), end: toISODate(end) };
}

/** Which financial month does a date belong to? */
export function monthKeyForDate(iso, startDay = 1) {
  const day = clamp(Math.trunc(startDay) || 1, 1, 28);
  if (day === 1) return monthKey(iso);
  const date = parseISODate(iso);
  if (!date) return '';
  // On or after the start day, the date belongs to the *next* labelled month.
  const shifted = new Date(date.getFullYear(), date.getMonth() + (date.getDate() >= day ? 1 : 0), 1);
  return monthKey(shifted);
}

/** Inclusive list of month keys, oldest first. */
export function monthRangeKeys(endKey, count) {
  const keys = [];
  const total = Math.max(1, Math.trunc(count) || 1);
  for (let i = total - 1; i >= 0; i -= 1) keys.push(addMonths(endKey, -i));
  return keys;
}

export function monthLabel(key, { long = false } = {}) {
  if (!isValidMonthKey(key)) return '';
  const date = new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 1);
  return new Intl.DateTimeFormat(locale(), {
    month: long ? 'long' : 'short',
    year: 'numeric'
  }).format(date);
}

export function monthShortLabel(key) {
  if (!isValidMonthKey(key)) return '';
  const date = new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 1);
  return new Intl.DateTimeFormat(locale(), { month: 'short' }).format(date);
}

export function formatDate(iso, { withYear = false } = {}) {
  const date = parseISODate(iso);
  if (!date) return '—';
  return new Intl.DateTimeFormat(locale(), {
    day: 'numeric',
    month: 'short',
    ...(withYear ? { year: 'numeric' } : {})
  }).format(date);
}

export function formatFullDate(iso) {
  const date = parseISODate(iso);
  if (!date) return '—';
  return new Intl.DateTimeFormat(locale(), {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
  }).format(date);
}

/** "Today", "Tomorrow", "In 4 days", "3 days ago". */
export function relativeDayLabel(iso, fromISO = todayISO()) {
  const diff = daysBetween(fromISO, iso);
  if (!parseISODate(iso)) return '—';
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  if (diff > 1) return `In ${diff} days`;
  return `${Math.abs(diff)} days ago`;
}

/* ============================================================
   Text
   ============================================================ */

/**
 * Lowercases, strips diacritics and collapses whitespace so that
 * "Café  Möller" matches "cafe moller".
 */
export function normalizeText(value) {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Safe substring match. User input is never compiled into a RegExp,
 * so no pattern injection and no catastrophic backtracking.
 */
export function matchesQuery(haystack, query) {
  const needle = normalizeText(query);
  if (!needle) return true;
  return normalizeText(haystack).includes(needle);
}

export function truncate(value, max = 80) {
  const text = typeof value === 'string' ? value : '';
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/* ============================================================
   Misc
   ============================================================ */

export function debounce(fn, wait = 200) {
  let timer = null;
  const debounced = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
  debounced.cancel = () => clearTimeout(timer);
  return debounced;
}

/** Index an array of `{id}` records by id. */
export function indexById(list) {
  const map = new Map();
  for (const item of list || []) {
    if (item && typeof item.id === 'string') map.set(item.id, item);
  }
  return map;
}

export function groupBy(list, keyOf) {
  const map = new Map();
  for (const item of list || []) {
    const key = keyOf(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return map;
}

/** Structured clone with a JSON fallback for older engines. */
export function deepClone(value) {
  if (typeof structuredClone === 'function') {
    try { return structuredClone(value); } catch { /* fall through */ }
  }
  return JSON.parse(JSON.stringify(value));
}
