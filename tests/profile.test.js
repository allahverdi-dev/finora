import { describe, test, expect } from './harness.js';
import {
  sanitizeDisplayName,
  isUsableDisplayName,
  validateDisplayName,
  initialsFor,
  daypartGreeting,
  greetingLine,
  NAME_MIN,
  NAME_MAX
} from '../js/profile.js';

describe('sanitizeDisplayName', () => {
  test('trims leading and trailing whitespace', () => {
    expect(sanitizeDisplayName('  Nina  ')).toBe('Nina');
  });

  test('collapses internal whitespace', () => {
    expect(sanitizeDisplayName('Nina    Petrova')).toBe('Nina Petrova');
  });

  test('strips control characters rather than keeping them', () => {
    const withControlChars = 'Ali' + String.fromCharCode(0, 7, 27) + 'Baba';
    expect(sanitizeDisplayName(withControlChars)).toBe('Ali Baba');
  });

  test('caps length at 40 without throwing', () => {
    const long = 'A'.repeat(60);
    const result = sanitizeDisplayName(long);
    expect(result).toHaveLength(NAME_MAX);
  });

  test('leaves legitimate Unicode names untouched', () => {
    expect(sanitizeDisplayName('İstanbul Əli')).toBe('İstanbul Əli');
    expect(sanitizeDisplayName('Zoë García')).toBe('Zoë García');
    expect(sanitizeDisplayName('田中')).toBe('田中');
  });

  test('non-string input becomes an empty string, not a crash', () => {
    expect(sanitizeDisplayName(null)).toBe('');
    expect(sanitizeDisplayName(undefined)).toBe('');
    expect(sanitizeDisplayName(42)).toBe('');
    expect(sanitizeDisplayName({})).toBe('');
  });
});

describe('isUsableDisplayName', () => {
  test('requires at least the minimum length', () => {
    expect(isUsableDisplayName('A')).toBeFalsy();
    expect(isUsableDisplayName('Al')).toBeTruthy();
  });
});

describe('validateDisplayName', () => {
  test('accepts a normal name', () => {
    const result = validateDisplayName('Nina');
    expect(result.ok).toBeTruthy();
    expect(result.value).toBe('Nina');
    expect(result.error).toBeNull();
  });

  test('rejects an empty name', () => {
    const result = validateDisplayName('');
    expect(result.ok).toBeFalsy();
    expect(result.value).toBe('');
    expect(result.error).toBeTruthy();
  });

  test('rejects a whitespace-only name', () => {
    const result = validateDisplayName('     ');
    expect(result.ok).toBeFalsy();
  });

  test('rejects a single meaningful character', () => {
    const result = validateDisplayName('A');
    expect(result.ok).toBeFalsy();
    expect(result.error).toContain(String(NAME_MIN));
  });

  test('a long name is constrained rather than rejected outright', () => {
    const result = validateDisplayName('A'.repeat(80));
    expect(result.ok).toBeTruthy();
    expect(result.value).toHaveLength(NAME_MAX);
  });

  test('accepts legitimate Unicode names of minimum length', () => {
    expect(validateDisplayName('İə').ok).toBeTruthy();
    expect(validateDisplayName('田中').ok).toBeTruthy();
  });

  test('control characters are removed before validating', () => {
    const withControlChars = 'Al' + String.fromCharCode(1, 2) + 'i';
    const result = validateDisplayName(withControlChars);
    expect(result.ok).toBeTruthy();
    expect(result.value).toBe('Al i');
  });
});

describe('initialsFor', () => {
  test('one word gives one initial', () => {
    expect(initialsFor('Nina')).toBe('N');
  });

  test('two words give two initials', () => {
    expect(initialsFor('Nina Petrova')).toBe('NP');
  });

  test('more than two words still gives only two initials', () => {
    expect(initialsFor('Nina Maria Petrova')).toBe('NM');
  });

  test('initials are uppercased', () => {
    expect(initialsFor('nina petrova')).toBe('NP');
  });

  test('an empty or unusable name gives no initials', () => {
    expect(initialsFor('')).toBe('');
    expect(initialsFor('   ')).toBe('');
    expect(initialsFor(null)).toBe('');
  });

  test('a leading multi-code-unit character is kept whole, not split as a surrogate half', () => {
    // '😀' is a surrogate pair in UTF-16; naive string indexing would grab
    // only half of it. Array.from is codepoint-aware, so the full emoji
    // survives as one "letter".
    expect(initialsFor('😀mile Rider')).toBe('😀R');
  });
});

describe('greetings', () => {
  test('daypartGreeting follows the local hour', () => {
    expect(daypartGreeting(new Date(2024, 0, 1, 3))).toBe('Still up');
    expect(daypartGreeting(new Date(2024, 0, 1, 9))).toBe('Good morning');
    expect(daypartGreeting(new Date(2024, 0, 1, 14))).toBe('Good afternoon');
    expect(daypartGreeting(new Date(2024, 0, 1, 20))).toBe('Good evening');
  });

  test('greetingLine includes the name when one is available', () => {
    expect(greetingLine('Nina', new Date(2024, 0, 1, 9))).toBe('Good morning, Nina');
  });

  test('greetingLine falls back to the plain daypart greeting without a name', () => {
    expect(greetingLine('', new Date(2024, 0, 1, 9))).toBe('Good morning');
    expect(greetingLine(undefined, new Date(2024, 0, 1, 9))).toBe('Good morning');
    expect(greetingLine(null, new Date(2024, 0, 1, 9))).toBe('Good morning');
  });

  test('greetingLine sanitises the name the same way sanitizeDisplayName does', () => {
    expect(greetingLine('  Nina  ', new Date(2024, 0, 1, 9))).toBe('Good morning, Nina');
  });
});
