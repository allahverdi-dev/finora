import { describe, test, expect } from './harness.js';
import { normalizeState, createEmptyState } from '../js/schema.js';
import { migrate } from '../js/migrations.js';
import { SCHEMA_VERSION } from '../js/config.js';

function baseState(overrides = {}) {
  return { ...createEmptyState(), ...overrides };
}

describe('normalizeState — hostile input', () => {
  test('anything that is not an object becomes a fresh state', () => {
    for (const input of [null, undefined, 'a string', 42, [], true]) {
      const { state, recovered } = normalizeState(input);
      expect(state.transactions).toHaveLength(0);
      expect(state.schemaVersion).toBe(SCHEMA_VERSION);
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        expect(recovered).toBeTruthy();
      }
    }
  });

  test('missing collections are replaced with empty ones', () => {
    const { state } = normalizeState({ schemaVersion: SCHEMA_VERSION });
    expect(state.transactions).toHaveLength(0);
    expect(state.budgets).toHaveLength(0);
    expect(state.goals).toHaveLength(0);
    expect(state.recurringItems).toHaveLength(0);
    expect(state.accounts.length).toBeGreaterThan(0);
    expect(state.categories.length).toBeGreaterThan(0);
  });

  test('collections of the wrong type are not fatal', () => {
    const { state } = normalizeState({
      schemaVersion: SCHEMA_VERSION,
      transactions: 'nope',
      budgets: { not: 'an array' },
      goals: 7
    });
    expect(state.transactions).toHaveLength(0);
    expect(state.budgets).toHaveLength(0);
  });
});

describe('normalizeState — transactions', () => {
  test('keeps valid records untouched', () => {
    const { state, report } = normalizeState(baseState({
      transactions: [{
        id: 'tx1', type: 'expense', title: 'Rent', amount: 1450,
        currency: 'USD', categoryId: 'cat-rent', accountId: 'acc-current',
        date: '2024-05-03', notes: '', recurringId: null,
        createdAt: '2024-05-03T00:00:00.000Z', updatedAt: '2024-05-03T00:00:00.000Z'
      }]
    }));
    expect(state.transactions).toHaveLength(1);
    expect(state.transactions[0].amount).toBe(1450);
    expect(report.dropped).toBe(0);
  });

  test('drops records with no usable amount but keeps the rest', () => {
    const { state, report } = normalizeState(baseState({
      transactions: [
        { id: 'a', amount: 'not a number', date: '2024-05-01', categoryId: 'cat-rent', accountId: 'acc-current' },
        { id: 'b', amount: 0, date: '2024-05-01', categoryId: 'cat-rent', accountId: 'acc-current' },
        { id: 'c', amount: 10, date: '2024-05-01', title: 'Kept', categoryId: 'cat-rent', accountId: 'acc-current' }
      ]
    }));
    expect(state.transactions).toHaveLength(1);
    expect(state.transactions[0].title).toBe('Kept');
    expect(report.dropped).toBe(2);
  });

  test('a negative amount becomes a positive expense', () => {
    const { state } = normalizeState(baseState({
      transactions: [{ id: 'a', amount: -25, date: '2024-05-01', categoryId: 'cat-rent', accountId: 'acc-current' }]
    }));
    expect(state.transactions[0].amount).toBe(25);
    expect(state.transactions[0].type).toBe('expense');
  });

  test('duplicate ids are re-issued rather than dropped', () => {
    const { state, report } = normalizeState(baseState({
      transactions: [
        { id: 'same', amount: 10, title: 'One', date: '2024-05-01', categoryId: 'cat-rent', accountId: 'acc-current' },
        { id: 'same', amount: 20, title: 'Two', date: '2024-05-02', categoryId: 'cat-rent', accountId: 'acc-current' }
      ]
    }));
    expect(state.transactions).toHaveLength(2);
    expect(state.transactions[0].id === state.transactions[1].id).toBeFalsy();
    expect(report.dropped).toBe(0);
  });

  test('an unreadable date falls back to the creation date', () => {
    const { state } = normalizeState(baseState({
      transactions: [{
        id: 'a', amount: 10, date: '31/02/2024', categoryId: 'cat-rent', accountId: 'acc-current',
        createdAt: '2024-04-09T10:00:00.000Z'
      }]
    }));
    expect(state.transactions[0].date).toBe('2024-04-09');
  });

  test('a missing category is reassigned, not deleted', () => {
    const { state } = normalizeState(baseState({
      transactions: [{ id: 'a', amount: 10, title: 'Orphan', date: '2024-05-01', categoryId: 'gone', accountId: 'acc-current' }]
    }));
    expect(state.transactions).toHaveLength(1);
    expect(state.transactions[0].categoryId).toBe('cat-recovered');
    expect(state.categories.some((category) => category.id === 'cat-recovered')).toBeTruthy();
  });

  test('a missing account is reassigned, not deleted', () => {
    const { state } = normalizeState(baseState({
      transactions: [{ id: 'a', amount: 10, title: 'Orphan', date: '2024-05-01', categoryId: 'cat-rent', accountId: 'gone' }]
    }));
    expect(state.transactions[0].accountId).toBe('acc-recovered');
  });

  test('an empty title gets a placeholder', () => {
    const { state } = normalizeState(baseState({
      transactions: [{ id: 'a', amount: 10, title: '   ', date: '2024-05-01', categoryId: 'cat-rent', accountId: 'acc-current' }]
    }));
    expect(state.transactions[0].title).toBe('Untitled transaction');
  });

  test('control characters are stripped from text fields', () => {
    const { state } = normalizeState(baseState({
      transactions: [{
        id: 'a', amount: 10, title: 'Shop'+String.fromCharCode(0,27)+'Name', date: '2024-05-01',
        categoryId: 'cat-rent', accountId: 'acc-current'
      }]
    }));
    expect(state.transactions[0].title).toBe('Shop Name');
  });

  test('an over-long title is truncated rather than rejected', () => {
    const { state } = normalizeState(baseState({
      transactions: [{
        id: 'a', amount: 10, title: 'M'.repeat(400), date: '2024-05-01',
        categoryId: 'cat-rent', accountId: 'acc-current'
      }]
    }));
    expect(state.transactions).toHaveLength(1);
    expect(state.transactions[0].title).toHaveLength(120);
  });

  test('an absurd amount is rejected rather than skewing every chart', () => {
    const { state } = normalizeState(baseState({
      transactions: [{ id: 'a', amount: 1e15, date: '2024-05-01', categoryId: 'cat-rent', accountId: 'acc-current' }]
    }));
    expect(state.transactions).toHaveLength(0);
  });
});

describe('normalizeState — budgets', () => {
  test('one budget survives per category and month', () => {
    const { state, report } = normalizeState(baseState({
      budgets: [
        { id: 'b1', categoryId: 'cat-groceries', month: '2024-05', limit: 400 },
        { id: 'b2', categoryId: 'cat-groceries', month: '2024-05', limit: 500 }
      ]
    }));
    expect(state.budgets).toHaveLength(1);
    expect(state.budgets[0].limit).toBe(500);
    expect(report.repaired).toBeGreaterThan(0);
  });

  test('budgets for a category that no longer exists are removed', () => {
    const { state, report } = normalizeState(baseState({
      budgets: [{ id: 'b1', categoryId: 'vanished', month: '2024-05', limit: 400 }]
    }));
    expect(state.budgets).toHaveLength(0);
    expect(report.dropped).toBe(1);
  });

  test('an invalid month or limit is rejected', () => {
    const { state } = normalizeState(baseState({
      budgets: [
        { id: 'b1', categoryId: 'cat-groceries', month: '2024-13', limit: 400 },
        { id: 'b2', categoryId: 'cat-groceries', month: '2024-05', limit: -5 },
        { id: 'b3', categoryId: 'cat-groceries', month: '2024-06', limit: 400 }
      ]
    }));
    expect(state.budgets).toHaveLength(1);
    expect(state.budgets[0].month).toBe('2024-06');
  });
});

describe('normalizeState — goals and recurring', () => {
  test('a negative saved amount is clamped to zero', () => {
    const { state } = normalizeState(baseState({
      goals: [{ id: 'g1', name: 'Fund', targetAmount: 1000, currentAmount: -50 }]
    }));
    expect(state.goals[0].currentAmount).toBe(0);
  });

  test('a goal with no target date stays valid', () => {
    const { state } = normalizeState(baseState({
      goals: [{ id: 'g1', name: 'Fund', targetAmount: 1000, currentAmount: 100, targetDate: null }]
    }));
    expect(state.goals).toHaveLength(1);
    expect(state.goals[0].targetDate).toBeNull();
  });

  test('an unusable target date becomes null rather than dropping the goal', () => {
    const { state } = normalizeState(baseState({
      goals: [{ id: 'g1', name: 'Fund', targetAmount: 1000, targetDate: 'someday' }]
    }));
    expect(state.goals).toHaveLength(1);
    expect(state.goals[0].targetDate).toBeNull();
  });

  test('recurring items default to active with a valid frequency', () => {
    const { state } = normalizeState(baseState({
      recurringItems: [{
        id: 'r1', title: 'Rent', amount: 100, frequency: 'fortnightly',
        categoryId: 'cat-rent', accountId: 'acc-current', nextDate: 'nonsense'
      }]
    }));
    expect(state.recurringItems[0].frequency).toBe('monthly');
    expect(state.recurringItems[0].active).toBe(true);
    expect(state.recurringItems[0].nextDate.length).toBe(10);
  });
});

describe('normalizeState — preferences', () => {
  test('an unknown currency or theme falls back', () => {
    const { state } = normalizeState(baseState({
      preferences: { currency: 'ZZZ', theme: 'neon', monthStartDay: 99, defaultAccountId: 'missing' }
    }));
    expect(state.preferences.currency).toBe('USD');
    expect(state.preferences.theme).toBe('system');
    expect(state.preferences.monthStartDay).toBe(28);
    expect(state.preferences.defaultAccountId).toBe('acc-current');
  });
});

describe('migrations', () => {
  test('v1 recurring becomes v2 recurringItems', () => {
    const migrated = migrate({
      schemaVersion: 1,
      recurring: [{ id: 'r1', title: 'Rent', amount: 100, nextDate: '2024-05-01' }]
    });
    expect(migrated.schemaVersion).toBe(SCHEMA_VERSION);
    expect(migrated.recurringItems).toHaveLength(1);
    expect(migrated.recurringItems[0].active).toBe(true);
    expect(migrated.recurring).toBe(undefined);
  });

  test('a v1 item with no next date is treated as paused', () => {
    const migrated = migrate({
      schemaVersion: 1,
      recurring: [{ id: 'r1', title: 'Old', amount: 100 }]
    });
    expect(migrated.recurringItems[0].active).toBe(false);
  });

  test('data from a newer schema is passed through, not mangled', () => {
    const report = { issues: [], repaired: 0, dropped: 0 };
    const migrated = migrate({ schemaVersion: 99, transactions: [] }, report);
    expect(migrated.schemaVersion).toBe(SCHEMA_VERSION);
    expect(report.issues.length).toBeGreaterThan(0);
  });

  test('a full round trip through normalizeState reaches the current version', () => {
    const { state } = normalizeState({
      schemaVersion: 1,
      recurring: [{ id: 'r1', title: 'Rent', amount: 100, nextDate: '2024-05-01', categoryId: 'cat-rent', accountId: 'acc-current' }]
    });
    expect(state.schemaVersion).toBe(SCHEMA_VERSION);
    expect(state.recurringItems).toHaveLength(1);
  });
});

describe('normalizeState — onboarding safety', () => {
  test('a fresh, empty payload still shows onboarding', () => {
    const { state } = normalizeState({ schemaVersion: SCHEMA_VERSION });
    expect(state.preferences.onboarded).toBe(false);
  });

  test('records without preferences are treated as an existing user', () => {
    // Losing preferences must not drop someone back onto the welcome screen,
    // where "Start with demo data" would wipe the data just recovered.
    const { state } = normalizeState({
      schemaVersion: SCHEMA_VERSION,
      transactions: [{ id: 'a', amount: 10, title: 'Real', date: '2024-05-01', categoryId: 'cat-rent', accountId: 'acc-current' }]
    });
    expect(state.preferences.onboarded).toBe(true);
  });

  test('an explicit false is still respected when there is no data', () => {
    const { state } = normalizeState({ schemaVersion: SCHEMA_VERSION, preferences: { onboarded: false } });
    expect(state.preferences.onboarded).toBe(false);
  });

  test('goals alone are enough to count as an existing user', () => {
    const { state } = normalizeState({
      schemaVersion: SCHEMA_VERSION,
      goals: [{ id: 'g', name: 'Fund', targetAmount: 100 }]
    });
    expect(state.preferences.onboarded).toBe(true);
  });
});

describe('normalizeState — displayName', () => {
  test('a fresh, empty state has an empty display name', () => {
    expect(createEmptyState().preferences.displayName).toBe('');
  });

  test('a valid stored name is kept as-is', () => {
    const { state } = normalizeState(baseState({
      preferences: { displayName: 'Nina', onboarded: true }
    }));
    expect(state.preferences.displayName).toBe('Nina');
  });

  test('whitespace around a stored name is trimmed', () => {
    const { state } = normalizeState(baseState({
      preferences: { displayName: '  Nina  ', onboarded: true }
    }));
    expect(state.preferences.displayName).toBe('Nina');
  });

  test('a non-string display name does not crash normalisation', () => {
    for (const bad of [42, null, {}, [], true]) {
      const { state } = normalizeState(baseState({ preferences: { displayName: bad, onboarded: true } }));
      expect(state.preferences.displayName).toBe('');
    }
  });

  test('a single leftover character after cleaning is cleared, not kept', () => {
    const { state, report } = normalizeState(baseState({
      preferences: { displayName: '   A   ', onboarded: true }
    }));
    expect(state.preferences.displayName).toBe('');
    expect(report.repaired).toBeGreaterThan(0);
  });

  test('a very long stored name is truncated rather than dropped', () => {
    const { state } = normalizeState(baseState({
      preferences: { displayName: 'N'.repeat(80), onboarded: true }
    }));
    expect(state.preferences.displayName).toHaveLength(40);
  });

  test('control characters in a stored name are cleaned up and reported', () => {
    const dirty = 'Ali' + String.fromCharCode(0, 27) + 'Baba';
    const { state, report } = normalizeState(baseState({
      preferences: { displayName: dirty, onboarded: true }
    }));
    expect(state.preferences.displayName).toBe('Ali Baba');
    expect(report.repaired).toBeGreaterThan(0);
  });

  test('missing preferences entirely still yields a usable, empty display name', () => {
    const { state } = normalizeState({ schemaVersion: SCHEMA_VERSION });
    expect(state.preferences.displayName).toBe('');
  });
});

describe('migrations — v2 to v3 (displayName)', () => {
  test('a v2 payload without preferences.displayName migrates safely', () => {
    const migrated = migrate({
      schemaVersion: 2,
      preferences: { currency: 'USD', onboarded: true },
      transactions: []
    });
    expect(migrated.schemaVersion).toBe(SCHEMA_VERSION);
    expect(migrated.preferences.displayName).toBe('');
  });

  test('migration preserves every financial record already present', () => {
    const payload = {
      schemaVersion: 2,
      preferences: { currency: 'USD', onboarded: true },
      transactions: [
        { id: 't1', type: 'expense', title: 'Rent', amount: 1450, currency: 'USD', categoryId: 'cat-rent', accountId: 'acc-current', date: '2024-05-03' }
      ],
      budgets: [{ id: 'b1', categoryId: 'cat-rent', month: '2024-05', limit: 1500 }],
      recurringItems: [],
      goals: [{ id: 'g1', name: 'Fund', targetAmount: 1000, currentAmount: 100 }]
    };

    const { state } = normalizeState(payload);
    expect(state.transactions).toHaveLength(1);
    expect(state.transactions[0].title).toBe('Rent');
    expect(state.budgets).toHaveLength(1);
    expect(state.goals).toHaveLength(1);
    expect(state.preferences.displayName).toBe('');
  });

  test('a v1 payload migrates all the way to v3 in one pass, gaining an empty display name', () => {
    const { state } = normalizeState({
      schemaVersion: 1,
      recurring: [{ id: 'r1', title: 'Rent', amount: 100, nextDate: '2024-05-01', categoryId: 'cat-rent', accountId: 'acc-current' }]
    });
    expect(state.schemaVersion).toBe(SCHEMA_VERSION);
    expect(state.recurringItems).toHaveLength(1);
    expect(state.preferences.displayName).toBe('');
  });

  test('an already-present v2 display name is not disturbed by the version bump', () => {
    const migrated = migrate({
      schemaVersion: 2,
      preferences: { currency: 'USD', onboarded: true, displayName: 'Nina' }
    });
    expect(migrated.preferences.displayName).toBe('Nina');
  });
});
