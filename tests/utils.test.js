import { describe, test, expect } from './harness.js';
import {
  parseAmount, roundMoney, safeDivide, sum,
  formatMoney, formatPercent,
  isValidISODate, parseISODate, toISODate, addDays, addMonths, daysBetween,
  monthKey, isValidMonthKey, monthRange, monthKeyForDate, monthRangeKeys,
  relativeDayLabel, normalizeText, matchesQuery, truncate
} from '../js/utils.js';

describe('numbers', () => {
  test('roundMoney keeps two decimals', () => {
    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
    expect(roundMoney(Number.NaN)).toBe(0);
  });

  test('sum adds and rounds', () => {
    expect(sum([0.1, 0.2, 0.3])).toBe(0.6);
    expect(sum([{ n: 5 }, { n: 2.5 }], (item) => item.n)).toBe(7.5);
  });

  test('safeDivide never returns Infinity or NaN', () => {
    expect(safeDivide(10, 0)).toBe(0);
    expect(safeDivide(10, 0, -1)).toBe(-1);
    expect(safeDivide(Number.NaN, 2)).toBe(0);
    expect(safeDivide(9, 3)).toBe(3);
  });
});

describe('parseAmount', () => {
  test('reads plain numbers', () => {
    expect(parseAmount('42')).toBe(42);
    expect(parseAmount('42.50')).toBe(42.5);
    expect(parseAmount(19.99)).toBe(19.99);
  });

  test('reads thousands separators in both conventions', () => {
    expect(parseAmount('1,234.56')).toBe(1234.56);
    expect(parseAmount('1.234,56')).toBe(1234.56);
    expect(parseAmount('1 234,56')).toBe(1234.56);
  });

  test('treats a lone comma as a decimal separator', () => {
    expect(parseAmount('12,50')).toBe(12.5);
  });

  test('treats a comma with three trailing digits as grouping', () => {
    expect(parseAmount('12,500')).toBe(12500);
  });

  test('handles currency symbols, signs and accounting parentheses', () => {
    expect(parseAmount('$1,299.00')).toBe(1299);
    expect(parseAmount('-45')).toBe(-45);
    expect(parseAmount('(45.00)')).toBe(-45);
  });

  test('rejects text that is not a number', () => {
    expect(parseAmount('abc')).toBeNull();
    expect(parseAmount('')).toBeNull();
    expect(parseAmount(null)).toBeNull();
    expect(parseAmount(undefined)).toBeNull();
  });
});

describe('currency formatting', () => {
  test('uses Intl, not string concatenation', () => {
    // Non-breaking spaces vary between ICU builds, so assert on the parts.
    const usd = formatMoney(1234.5, 'USD');
    expect(usd).toContain('1,234.50');
    expect(usd).toContain('$');
  });

  test('formats each supported currency without throwing', () => {
    for (const code of ['USD', 'EUR', 'GBP', 'AZN']) {
      expect(typeof formatMoney(10, code)).toBe('string');
    }
  });

  test('falls back to USD for an unknown code', () => {
    expect(formatMoney(5, 'XXX')).toContain('$');
  });

  test('handles very large and very small amounts', () => {
    expect(formatMoney(9876543.21, 'USD')).toContain('9,876,543.21');
    expect(formatMoney(0.01, 'USD')).toContain('0.01');
    expect(formatMoney(Number.NaN, 'USD')).toContain('0.00');
  });

  test('signDisplay marks positives when asked', () => {
    expect(formatMoney(10, 'USD', { signed: true })).toContain('+');
    expect(formatMoney(-10, 'USD', { signed: true })).toContain('-');
  });

  test('formatPercent takes a fraction', () => {
    expect(formatPercent(0.615, 1)).toContain('61.5');
    expect(formatPercent(0, 0)).toContain('0');
  });
});

describe('date validation', () => {
  test('accepts real dates only', () => {
    expect(isValidISODate('2024-02-29')).toBeTruthy();
    expect(isValidISODate('2023-02-29')).toBeFalsy();
    expect(isValidISODate('2024-13-01')).toBeFalsy();
    expect(isValidISODate('2024-1-1')).toBeFalsy();
    expect(isValidISODate('not a date')).toBeFalsy();
    expect(isValidISODate(20240101)).toBeFalsy();
  });

  test('parses into local time, not UTC', () => {
    const date = parseISODate('2024-03-01');
    expect(date.getDate()).toBe(1);
    expect(date.getMonth()).toBe(2);
    expect(toISODate(date)).toBe('2024-03-01');
  });
});

describe('date arithmetic', () => {
  test('addDays crosses month and year boundaries', () => {
    expect(addDays('2024-01-31', 1)).toBe('2024-02-01');
    expect(addDays('2024-12-31', 1)).toBe('2025-01-01');
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
  });

  test('addMonths works on month keys', () => {
    expect(addMonths('2024-01', 1)).toBe('2024-02');
    expect(addMonths('2024-12', 1)).toBe('2025-01');
    expect(addMonths('2024-01', -1)).toBe('2023-12');
  });

  test('daysBetween is signed', () => {
    expect(daysBetween('2024-01-01', '2024-01-31')).toBe(30);
    expect(daysBetween('2024-01-31', '2024-01-01')).toBe(-30);
    expect(daysBetween('2024-01-01', '2024-01-01')).toBe(0);
  });

  test('monthKey and isValidMonthKey', () => {
    expect(monthKey('2024-07-15')).toBe('2024-07');
    expect(monthKey(new Date(2024, 6, 15))).toBe('2024-07');
    expect(isValidMonthKey('2024-07')).toBeTruthy();
    expect(isValidMonthKey('2024-13')).toBeFalsy();
  });

  test('monthRangeKeys returns oldest first', () => {
    expect(monthRangeKeys('2024-03', 3)).toEqual(['2024-01', '2024-02', '2024-03']);
  });
});

describe('financial month', () => {
  test('day 1 gives the calendar month', () => {
    expect(monthRange('2024-02', 1)).toEqual({ start: '2024-02-01', end: '2024-02-29' });
    expect(monthRange('2024-04', 1)).toEqual({ start: '2024-04-01', end: '2024-04-30' });
  });

  test('a custom start day shifts the window back', () => {
    expect(monthRange('2024-03', 25)).toEqual({ start: '2024-02-25', end: '2024-03-24' });
  });

  test('dates map to the right financial month', () => {
    expect(monthKeyForDate('2024-02-24', 25)).toBe('2024-02');
    expect(monthKeyForDate('2024-02-25', 25)).toBe('2024-03');
    expect(monthKeyForDate('2024-02-25', 1)).toBe('2024-02');
  });
});

describe('relative day labels', () => {
  test('names the days around today', () => {
    expect(relativeDayLabel('2024-05-10', '2024-05-10')).toBe('Today');
    expect(relativeDayLabel('2024-05-11', '2024-05-10')).toBe('Tomorrow');
    expect(relativeDayLabel('2024-05-09', '2024-05-10')).toBe('Yesterday');
    expect(relativeDayLabel('2024-05-14', '2024-05-10')).toBe('In 4 days');
    expect(relativeDayLabel('2024-05-06', '2024-05-10')).toBe('4 days ago');
  });
});

describe('search text', () => {
  test('normalizes case, accents and whitespace', () => {
    expect(normalizeText('  Café   MÖLLER ')).toBe('cafe moller');
  });

  test('matches as a plain substring', () => {
    expect(matchesQuery('Weekly food shop', 'food')).toBeTruthy();
    expect(matchesQuery('Weekly food shop', 'FOOD')).toBeTruthy();
    expect(matchesQuery('Café Möller', 'cafe')).toBeTruthy();
    expect(matchesQuery('Weekly food shop', 'petrol')).toBeFalsy();
  });

  test('an empty query matches everything', () => {
    expect(matchesQuery('anything', '')).toBeTruthy();
    expect(matchesQuery('anything', '   ')).toBeTruthy();
  });

  test('regex metacharacters are treated literally, not compiled', () => {
    // If the query were made into a RegExp, ".*" would match everything.
    expect(matchesQuery('Weekly food shop', '.*')).toBeFalsy();
    expect(matchesQuery('Price (net)', '(net)')).toBeTruthy();
    expect(matchesQuery('50% off', '50%')).toBeTruthy();
    expect(matchesQuery('anything', '[a-z]')).toBeFalsy();
  });

  test('truncate adds an ellipsis only when needed', () => {
    expect(truncate('short', 10)).toBe('short');
    expect(truncate('a'.repeat(20), 10)).toHaveLength(10);
  });
});
