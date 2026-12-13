import { describe, test, expect } from './harness.js';
import { normalizeState, createEmptyState } from '../js/schema.js';
import { replaceState, getState, commit } from '../js/store.js';
import { buildDemoState } from '../js/demo.js';
import { buildBackup, readBackup } from '../js/import-export.js';

import {
  filterTransactions, sortTransactions, totalsFor, categoryBreakdown,
  transactionsForMonth, spentInCategory, validateTransaction, groupByDate
} from '../js/transactions.js';

import {
  budgetState, budgetStateLabel, evaluateBudget, monthSummary,
  availableCategories, validateBudget, findBudget
} from '../js/budgets.js';

import {
  monthlyEquivalent, yearlyEquivalent, nextOccurrence, occurrencesBetween,
  upcomingPayments, overduePayments, monthlyTotals as recurringMonthlyTotals, markOccurrencePaid
} from '../js/recurring.js';

import { evaluateGoal, goalsSummary, describeDeadline } from '../js/goals.js';
import { monthlySeries, periodTotals, monthOverMonth, categoryTotals } from '../js/analytics.js';
import { accountBalance, primaryBalance } from '../js/accounts.js';

/* ============================================================
   Fixtures
   ============================================================ */

function tx(overrides) {
  return {
    id: `tx-${Math.random().toString(36).slice(2, 9)}`,
    type: 'expense',
    title: 'Item',
    amount: 10,
    currency: 'USD',
    categoryId: 'cat-groceries',
    accountId: 'acc-current',
    date: '2024-05-10',
    notes: '',
    recurringId: null,
    createdAt: '2024-05-10T00:00:00.000Z',
    updatedAt: '2024-05-10T00:00:00.000Z',
    ...overrides
  };
}

/** A small, fully-valid state for the selectors to work over. */
function fixture(overrides = {}) {
  const { state } = normalizeState({
    ...createEmptyState(),
    transactions: [
      tx({ id: 't1', title: 'Monthly salary', amount: 4000, type: 'income', categoryId: 'cat-salary', date: '2024-05-01' }),
      tx({ id: 't2', title: 'Flat rent', amount: 1450, categoryId: 'cat-rent', date: '2024-05-03' }),
      tx({ id: 't3', title: 'Corner Market', amount: 62.4, categoryId: 'cat-groceries', date: '2024-05-08' }),
      tx({ id: 't4', title: 'Ramen bar', amount: 18.5, categoryId: 'cat-restaurant', date: '2024-05-12', accountId: 'acc-card' }),
      tx({ id: 't5', title: 'Corner Market', amount: 41.1, categoryId: 'cat-groceries', date: '2024-05-19', notes: 'stocking up' }),
      tx({ id: 't6', title: 'Previous month rent', amount: 1450, categoryId: 'cat-rent', date: '2024-04-03' }),
      tx({ id: 't7', title: 'Salary April', amount: 3800, type: 'income', categoryId: 'cat-salary', date: '2024-04-01' })
    ],
    budgets: [
      { id: 'b1', categoryId: 'cat-groceries', month: '2024-05', limit: 200 },
      { id: 'b2', categoryId: 'cat-rent', month: '2024-05', limit: 1400 },
      { id: 'b3', categoryId: 'cat-restaurant', month: '2024-05', limit: 15 }
    ],
    ...overrides
  });
  return state;
}

/* ============================================================
   Transactions
   ============================================================ */

describe('transaction filtering', () => {
  const state = fixture();

  test('no filters returns everything', () => {
    expect(filterTransactions(state, {})).toHaveLength(7);
  });

  test('filters by type', () => {
    expect(filterTransactions(state, { type: 'income' })).toHaveLength(2);
    expect(filterTransactions(state, { type: 'expense' })).toHaveLength(5);
  });

  test('filters by category', () => {
    expect(filterTransactions(state, { categoryId: 'cat-groceries' })).toHaveLength(2);
  });

  test('filters by account', () => {
    expect(filterTransactions(state, { accountId: 'acc-card' })).toHaveLength(1);
  });

  test('filters by an inclusive date range', () => {
    expect(filterTransactions(state, { from: '2024-05-01', to: '2024-05-31' })).toHaveLength(5);
    expect(filterTransactions(state, { from: '2024-05-03', to: '2024-05-03' })).toHaveLength(1);
  });

  test('ignores an invalid date bound rather than returning nothing', () => {
    expect(filterTransactions(state, { from: 'rubbish' })).toHaveLength(7);
  });

  test('searches titles, notes and category names', () => {
    expect(filterTransactions(state, { query: 'ramen' })).toHaveLength(1);
    expect(filterTransactions(state, { query: 'stocking' })).toHaveLength(1);
    expect(filterTransactions(state, { query: 'groceries' })).toHaveLength(2);
  });

  test('combines filters', () => {
    const rows = filterTransactions(state, { type: 'expense', categoryId: 'cat-groceries', query: 'corner' });
    expect(rows).toHaveLength(2);
  });

  test('separates recurring from one-off entries', () => {
    const withRecurring = fixture({
      transactions: [tx({ id: 'r', recurringId: 'rec-1' }), tx({ id: 'o' })]
    });
    expect(filterTransactions(withRecurring, { recurring: 'recurring' })).toHaveLength(1);
    expect(filterTransactions(withRecurring, { recurring: 'oneoff' })).toHaveLength(1);
  });
});

describe('transaction sorting', () => {
  const state = fixture();
  const all = filterTransactions(state, {});

  test('sorts by amount in both directions', () => {
    const ascending = sortTransactions(state, all, 'amount', 'asc');
    const descending = sortTransactions(state, all, 'amount', 'desc');
    expect(ascending[0].amount).toBe(18.5);
    expect(descending[0].amount).toBe(4000);
  });

  test('sorts by date newest first by default', () => {
    const rows = sortTransactions(state, all, 'date', 'desc');
    expect(rows[0].date).toBe('2024-05-19');
    expect(rows[rows.length - 1].date).toBe('2024-04-01');
  });

  test('sorts by title alphabetically', () => {
    const rows = sortTransactions(state, all, 'title', 'asc');
    expect(rows[0].title).toBe('Corner Market');
  });

  test('is stable for equal keys', () => {
    const equalAmounts = fixture({
      transactions: [
        tx({ id: 'a', amount: 50, date: '2024-05-01' }),
        tx({ id: 'b', amount: 50, date: '2024-05-01' })
      ]
    });
    const rows = filterTransactions(equalAmounts, {});
    const first = sortTransactions(equalAmounts, rows, 'amount', 'asc').map((row) => row.id).join();
    const second = sortTransactions(equalAmounts, rows, 'amount', 'asc').map((row) => row.id).join();
    expect(first).toBe(second);
  });

  test('does not mutate the input array', () => {
    const before = all.map((row) => row.id).join();
    sortTransactions(state, all, 'amount', 'asc');
    expect(all.map((row) => row.id).join()).toBe(before);
  });
});

describe('monthly totals', () => {
  const state = fixture();

  test('adds income and expenses for one month', () => {
    const totals = totalsFor(transactionsForMonth(state, '2024-05'), 'USD');
    expect(totals.income).toBe(4000);
    expect(totals.expenses).toBeCloseTo(1572);
    expect(totals.net).toBeCloseTo(2428);
  });

  test('savings rate is net over income', () => {
    const totals = totalsFor(transactionsForMonth(state, '2024-05'), 'USD');
    expect(totals.savingsRate).toBeCloseTo(0.607, 3);
  });

  test('savings rate is zero, not NaN, when there is no income', () => {
    const totals = totalsFor([tx({ amount: 100 })], 'USD');
    expect(totals.savingsRate).toBe(0);
    expect(totals.net).toBe(-100);
  });

  test('other currencies are excluded and counted, never summed in', () => {
    const totals = totalsFor([
      tx({ amount: 100, currency: 'USD' }),
      tx({ amount: 100, currency: 'EUR' }),
      tx({ amount: 50, currency: 'GBP' })
    ], 'USD');
    expect(totals.expenses).toBe(100);
    expect(totals.excludedCount).toBe(2);
    expect(totals.excludedCurrencies.sort().join()).toBe('EUR,GBP');
  });

  test('an empty month totals zero', () => {
    const totals = totalsFor(transactionsForMonth(state, '2023-01'), 'USD');
    expect(totals.income).toBe(0);
    expect(totals.expenses).toBe(0);
    expect(totals.net).toBe(0);
  });
});

describe('category breakdown', () => {
  const state = fixture();

  test('ranks categories by spend and computes shares', () => {
    const { rows, total } = categoryBreakdown(state, transactionsForMonth(state, '2024-05'));
    expect(rows[0].name).toBe('Rent');
    expect(rows[0].amount).toBe(1450);
    expect(total).toBeCloseTo(1572);
    expect(rows[0].share).toBeCloseTo(0.922, 3);
  });

  test('collapses the tail into an Other row when limited', () => {
    const { rows } = categoryBreakdown(state, transactionsForMonth(state, '2024-05'), { limit: 1 });
    expect(rows).toHaveLength(2);
    expect(rows[1].categoryId).toBe('__other__');
    expect(rows[1].amount).toBeCloseTo(122);
  });

  test('shares sum to one', () => {
    const { rows } = categoryBreakdown(state, transactionsForMonth(state, '2024-05'));
    const totalShare = rows.reduce((total, row) => total + row.share, 0);
    expect(totalShare).toBeCloseTo(1, 3);
  });
});

describe('grouping and validation', () => {
  const state = fixture();

  test('groupByDate keeps sorted order and buckets by day', () => {
    const rows = sortTransactions(state, filterTransactions(state, {}), 'date', 'desc');
    const groups = groupByDate(rows);
    expect(groups[0].date).toBe('2024-05-19');
    expect(groups).toHaveLength(7);
  });

  test('a valid transaction passes', () => {
    const result = validateTransaction({
      title: 'Coffee', amount: '3.50', type: 'expense', date: '2024-05-01',
      categoryId: 'cat-groceries', accountId: 'acc-current'
    }, state);
    expect(result.ok).toBeTruthy();
    expect(result.value.amount).toBe(3.5);
  });

  test('every rule is enforced', () => {
    const result = validateTransaction({
      title: '', amount: '0', type: 'transfer', date: '2024-02-31',
      categoryId: 'nope', accountId: 'nope'
    }, state);
    expect(result.ok).toBeFalsy();
    expect(Object.keys(result.errors).sort().join()).toBe('accountId,amount,categoryId,date,title,type');
  });

  test('a negative amount is rejected by the form even though storage repairs it', () => {
    const result = validateTransaction({
      title: 'Refund', amount: '-20', type: 'expense', date: '2024-05-01',
      categoryId: 'cat-groceries', accountId: 'acc-current'
    }, state);
    expect(result.ok).toBeFalsy();
    expect(result.errors.amount).toBeTruthy();
  });
});

/* ============================================================
   Budgets
   ============================================================ */

describe('budget calculations', () => {
  const state = fixture();

  test('spent, remaining and percentage come from the transactions', () => {
    const budget = findBudget(state, 'cat-groceries', '2024-05');
    const row = evaluateBudget(state, budget);
    expect(row.allocated).toBe(200);
    expect(row.spent).toBeCloseTo(103.5);
    expect(row.remaining).toBeCloseTo(96.5);
    expect(row.percentUsed).toBe(52);
  });

  test('state thresholds sit at 80% and 100%', () => {
    expect(budgetState(0.79)).toBe('normal');
    expect(budgetState(0.8)).toBe('warn');
    expect(budgetState(1)).toBe('warn');
    expect(budgetState(1.0001)).toBe('over');
  });

  test('every state has a text label, so colour is never the only signal', () => {
    expect(budgetStateLabel('normal')).toBe('On track');
    expect(budgetStateLabel('warn')).toBe('Approaching limit');
    expect(budgetStateLabel('over')).toBe('Over budget');
  });

  test('an exceeded budget reports a negative remainder', () => {
    const budget = findBudget(state, 'cat-restaurant', '2024-05');
    const row = evaluateBudget(state, budget);
    expect(row.state).toBe('over');
    expect(row.remaining).toBeLessThan(0);
  });

  test('spending is scoped to the budget month', () => {
    expect(spentInCategory(state, 'cat-rent', '2024-05')).toBe(1450);
    expect(spentInCategory(state, 'cat-rent', '2024-04')).toBe(1450);
    expect(spentInCategory(state, 'cat-rent', '2024-03')).toBe(0);
  });

  test('the month summary rolls the categories up', () => {
    const summary = monthSummary(state, '2024-05');
    expect(summary.count).toBe(3);
    expect(summary.allocated).toBe(1615);
    expect(summary.spent).toBeCloseTo(1572);
    expect(summary.overCount).toBe(2);
  });

  test('a month with no budgets summarises to zero without dividing by zero', () => {
    const summary = monthSummary(state, '2023-01');
    expect(summary.allocated).toBe(0);
    expect(summary.ratio).toBe(0);
  });

  test('categories already budgeted are not offered again', () => {
    const available = availableCategories(state, '2024-05');
    expect(available.some((category) => category.id === 'cat-groceries')).toBeFalsy();
    expect(available.some((category) => category.id === 'cat-transport')).toBeTruthy();
  });

  test('a second budget for the same category and month is rejected', () => {
    const result = validateBudget({ categoryId: 'cat-groceries', month: '2024-05', limit: '300' }, state);
    expect(result.ok).toBeFalsy();
    expect(result.errors.categoryId).toContain('already has a budget');
  });

  test('editing an existing budget does not clash with itself', () => {
    const budget = findBudget(state, 'cat-groceries', '2024-05');
    const result = validateBudget(
      { categoryId: 'cat-groceries', month: '2024-05', limit: '300' },
      state,
      { existingId: budget.id }
    );
    expect(result.ok).toBeTruthy();
  });

  test('budgets cannot be set on income categories', () => {
    const result = validateBudget({ categoryId: 'cat-salary', month: '2024-05', limit: '300' }, state);
    expect(result.ok).toBeFalsy();
  });
});

/* ============================================================
   Recurring
   ============================================================ */

describe('recurring frequency maths', () => {
  test('monthly equivalents follow the stated formulas', () => {
    expect(monthlyEquivalent(100, 'monthly')).toBe(100);
    expect(monthlyEquivalent(300, 'quarterly')).toBe(100);
    expect(monthlyEquivalent(1200, 'yearly')).toBe(100);
    // weekly: 52 payments a year, spread over 12 months
    expect(monthlyEquivalent(26.5, 'weekly')).toBeCloseTo(114.83);
  });

  test('an unknown frequency is treated as monthly', () => {
    expect(monthlyEquivalent(50, 'fortnightly')).toBe(50);
  });

  test('yearly equivalents are twelve monthly ones', () => {
    expect(yearlyEquivalent(99, 'yearly')).toBeCloseTo(99);
    expect(yearlyEquivalent(10, 'monthly')).toBe(120);
  });

  test('a yearly subscription is comparable to a monthly one', () => {
    // The Stitch design showed £99/year as ~£8.25/month; confirm the maths.
    expect(monthlyEquivalent(99, 'yearly')).toBeCloseTo(8.25);
  });
});

describe('recurring occurrences', () => {
  test('the next occurrence respects the frequency', () => {
    expect(nextOccurrence('2024-05-10', 'weekly')).toBe('2024-05-17');
    expect(nextOccurrence('2024-05-10', 'monthly')).toBe('2024-06-10');
    expect(nextOccurrence('2024-05-10', 'quarterly')).toBe('2024-08-10');
    expect(nextOccurrence('2024-05-10', 'yearly')).toBe('2025-05-10');
  });

  test('month-end dates clamp instead of spilling into the next month', () => {
    expect(nextOccurrence('2024-01-31', 'monthly')).toBe('2024-02-29');
    expect(nextOccurrence('2023-01-31', 'monthly')).toBe('2023-02-28');
    expect(nextOccurrence('2024-08-31', 'monthly')).toBe('2024-09-30');
  });

  test('weekly items produce four or five occurrences in a 30-day window', () => {
    const item = { nextDate: '2024-05-01', frequency: 'weekly' };
    const dates = occurrencesBetween(item, '2024-05-01', '2024-05-31');
    expect(dates).toHaveLength(5);
    expect(dates[0]).toBe('2024-05-01');
    expect(dates[4]).toBe('2024-05-29');
  });

  test('a schedule left in the past is fast-forwarded into the window', () => {
    const item = { nextDate: '2023-01-05', frequency: 'monthly' };
    const dates = occurrencesBetween(item, '2024-05-01', '2024-05-31');
    expect(dates).toEqual(['2024-05-05']);
  });

  test('a window before the schedule starts is empty', () => {
    const item = { nextDate: '2024-09-01', frequency: 'monthly' };
    expect(occurrencesBetween(item, '2024-05-01', '2024-05-31')).toHaveLength(0);
  });

  test('an invalid date yields no occurrences instead of looping', () => {
    expect(occurrencesBetween({ nextDate: 'nope', frequency: 'monthly' }, '2024-05-01', '2024-05-31')).toHaveLength(0);
  });
});

describe('upcoming payments', () => {
  const state = fixture({
    recurringItems: [
      { id: 'r1', title: 'Rent', amount: 1450, type: 'expense', frequency: 'monthly', categoryId: 'cat-rent', accountId: 'acc-current', nextDate: '2024-05-20', active: true },
      { id: 'r2', title: 'Paused gym', amount: 34, type: 'expense', frequency: 'monthly', categoryId: 'cat-health', accountId: 'acc-current', nextDate: '2024-05-22', active: false },
      { id: 'r3', title: 'Transit', amount: 26.5, type: 'expense', frequency: 'weekly', categoryId: 'cat-transport', accountId: 'acc-current', nextDate: '2024-05-21', active: true }
    ]
  });

  test('paused items are excluded', () => {
    const rows = upcomingPayments(state, 30, '2024-05-15');
    expect(rows.some((row) => row.item.title === 'Paused gym')).toBeFalsy();
  });

  test('rows are ordered by date and carry the days remaining', () => {
    const rows = upcomingPayments(state, 30, '2024-05-15');
    expect(rows[0].date).toBe('2024-05-20');
    expect(rows[0].daysAway).toBe(5);
    expect(rows.length).toBeGreaterThan(1);
  });

  test('a weekly item appears several times in the window', () => {
    const rows = upcomingPayments(state, 30, '2024-05-15').filter((row) => row.item.id === 'r3');
    expect(rows).toHaveLength(4);
  });

  test('occurrences already recorded are flagged as paid', () => {
    const paidState = fixture({
      transactions: [tx({ id: 'p1', recurringId: 'r1', date: '2024-05-20', amount: 1450 })],
      recurringItems: [
        { id: 'r1', title: 'Rent', amount: 1450, type: 'expense', frequency: 'monthly', categoryId: 'cat-rent', accountId: 'acc-current', nextDate: '2024-05-20', active: true }
      ]
    });
    const rows = upcomingPayments(paidState, 30, '2024-05-15');
    expect(rows[0].paid).toBeTruthy();
  });

  test('monthly cost totals only active items in the default currency', () => {
    const totals = recurringMonthlyTotals(state);
    // Rent 1450 + transit 26.50 weekly (114.83); the paused gym is excluded.
    expect(totals.expense).toBeCloseTo(1564.83);
    expect(totals.income).toBe(0);
  });
});

describe('marking a recurring payment as paid', () => {
  test('creates one transaction and refuses to create a second', () => {
    replaceState(fixture({
      transactions: [],
      recurringItems: [
        { id: 'r1', title: 'Rent', amount: 1450, type: 'expense', frequency: 'monthly', categoryId: 'cat-rent', accountId: 'acc-current', nextDate: '2024-05-20', active: true }
      ]
    }));

    const first = markOccurrencePaid('r1', '2024-05-20');
    expect(first.ok).toBeTruthy();
    expect(getState().transactions).toHaveLength(1);
    expect(getState().transactions[0].recurringId).toBe('r1');

    const second = markOccurrencePaid('r1', '2024-05-20');
    expect(second.ok).toBeFalsy();
    expect(second.duplicate).toBeTruthy();
    expect(getState().transactions).toHaveLength(1);
  });

  test('paying the due occurrence advances the schedule', () => {
    replaceState(fixture({
      transactions: [],
      recurringItems: [
        { id: 'r1', title: 'Rent', amount: 1450, type: 'expense', frequency: 'monthly', categoryId: 'cat-rent', accountId: 'acc-current', nextDate: '2024-05-20', active: true }
      ]
    }));

    markOccurrencePaid('r1', '2024-05-20');
    const item = getState().recurringItems.find((entry) => entry.id === 'r1');
    expect(item.nextDate).toBe('2024-06-20');
    expect(item.lastPaidDate).toBe('2024-05-20');
  });

  test('paying a later occurrence early does not skip the ones in between', () => {
    replaceState(fixture({
      transactions: [],
      recurringItems: [
        { id: 'r1', title: 'Transit', amount: 26.5, type: 'expense', frequency: 'weekly', categoryId: 'cat-transport', accountId: 'acc-current', nextDate: '2024-05-06', active: true }
      ]
    }));

    markOccurrencePaid('r1', '2024-05-20');
    const item = getState().recurringItems.find((entry) => entry.id === 'r1');
    expect(item.nextDate).toBe('2024-05-06');
  });

  test('an unknown item is a no-op', () => {
    replaceState(fixture({ transactions: [], recurringItems: [] }));
    expect(markOccurrencePaid('missing', '2024-05-20').ok).toBeFalsy();
    expect(getState().transactions).toHaveLength(0);
  });
});

/* ============================================================
   Goals
   ============================================================ */

describe('goal progress', () => {
  test('progress, percentage and remainder', () => {
    const result = evaluateGoal(
      { name: 'Fund', targetAmount: 10000, currentAmount: 2500, targetDate: '2024-11-01' },
      '2024-05-01'
    );
    expect(result.progress).toBeCloseTo(0.25);
    expect(result.percent).toBe(25);
    expect(result.remaining).toBe(7500);
    expect(result.complete).toBeFalsy();
  });

  test('months remaining rounds partial months up', () => {
    const result = evaluateGoal(
      { name: 'Fund', targetAmount: 1000, currentAmount: 0, targetDate: '2024-08-01' },
      '2024-05-01'
    );
    expect(result.monthsRemaining).toBe(3);
  });

  test('the suggested contribution divides the remainder over the months left', () => {
    const result = evaluateGoal(
      { name: 'Fund', targetAmount: 1000, currentAmount: 100, targetDate: '2024-08-01' },
      '2024-05-01'
    );
    expect(result.suggestedMonthly).toBeCloseTo(300);
  });

  test('a goal without a deadline suggests nothing rather than guessing', () => {
    const result = evaluateGoal({ name: 'Fund', targetAmount: 1000, currentAmount: 100, targetDate: null }, '2024-05-01');
    expect(result.hasDeadline).toBeFalsy();
    expect(result.suggestedMonthly).toBeNull();
    expect(result.monthsRemaining).toBeNull();
    expect(describeDeadline(result)).toBe('No deadline');
  });

  test('a completed goal reports 100% and needs nothing more', () => {
    const result = evaluateGoal({ name: 'Fund', targetAmount: 1000, currentAmount: 1200, targetDate: '2024-08-01' }, '2024-05-01');
    expect(result.complete).toBeTruthy();
    expect(result.percent).toBe(100);
    expect(result.remaining).toBe(0);
    expect(result.suggestedMonthly).toBe(0);
  });

  test('a passed deadline is flagged and the whole remainder becomes due', () => {
    const result = evaluateGoal({ name: 'Fund', targetAmount: 1000, currentAmount: 200, targetDate: '2024-01-01' }, '2024-05-01');
    expect(result.overdue).toBeTruthy();
    expect(result.monthsRemaining).toBe(0);
    expect(result.suggestedMonthly).toBe(800);
    expect(describeDeadline(result)).toContain('Overdue');
  });

  test('a zero target does not divide by zero', () => {
    const result = evaluateGoal({ name: 'Broken', targetAmount: 0, currentAmount: 0, targetDate: null });
    expect(result.progress).toBe(0);
    expect(result.percent).toBe(0);
  });

  test('the portfolio summary caps saved at target', () => {
    const state = fixture({
      goals: [
        { id: 'g1', name: 'A', targetAmount: 1000, currentAmount: 1500, currency: 'USD' },
        { id: 'g2', name: 'B', targetAmount: 2000, currentAmount: 500, currency: 'USD' }
      ]
    });
    const summary = goalsSummary(state);
    expect(summary.target).toBe(3000);
    expect(summary.saved).toBe(1500);
    expect(summary.complete).toBe(1);
  });
});

/* ============================================================
   Analytics
   ============================================================ */

describe('analytics', () => {
  const state = fixture();

  test('the series buckets transactions into the right months', () => {
    const series = monthlySeries(state, { months: 3, endKey: '2024-05' });
    expect(series).toHaveLength(3);
    expect(series.map((point) => point.key)).toEqual(['2024-03', '2024-04', '2024-05']);
    expect(series[2].income).toBe(4000);
    expect(series[1].income).toBe(3800);
    expect(series[0].count).toBe(0);
  });

  test('period totals average across the months requested', () => {
    const totals = periodTotals(monthlySeries(state, { months: 2, endKey: '2024-05' }));
    expect(totals.income).toBe(7800);
    expect(totals.averageIncome).toBe(3900);
    expect(totals.months).toBe(2);
  });

  test('month over month reports absolute and relative change', () => {
    const mom = monthOverMonth(monthlySeries(state, { months: 2, endKey: '2024-05' }));
    expect(mom.income.absolute).toBe(200);
    expect(mom.income.percent).toBeCloseTo(0.0526, 4);
  });

  test('percentage change is null rather than infinite when the base is zero', () => {
    const mom = monthOverMonth(monthlySeries(state, { months: 2, endKey: '2024-04' }));
    expect(mom.income.percent).toBeNull();
    expect(mom.income.absolute).toBe(3800);
  });

  test('a single-month series has nothing to compare', () => {
    expect(monthOverMonth(monthlySeries(state, { months: 1 }))).toBeNull();
  });

  test('category totals span the whole period', () => {
    const { rows, total } = categoryTotals(state, { months: 2, endKey: '2024-05' });
    const rent = rows.find((row) => row.name === 'Rent');
    expect(rent.amount).toBe(2900);
    expect(rent.monthlyAverage).toBe(1450);
    expect(total).toBeCloseTo(3022);
  });
});

/* ============================================================
   Accounts
   ============================================================ */

describe('account balances', () => {
  const state = fixture();

  test('a balance is the opening balance plus its own transactions', () => {
    // acc-current: +4000 +3800 -1450 -62.40 -41.10 -1450
    expect(accountBalance(state, 'acc-current')).toBeCloseTo(4796.5);
    expect(accountBalance(state, 'acc-card')).toBeCloseTo(-18.5);
  });

  test('balances can be taken as at a date', () => {
    expect(accountBalance(state, 'acc-current', '2024-04-30')).toBeCloseTo(2350);
  });

  test('the headline balance flags when other currencies exist', () => {
    const mixed = fixture({
      accounts: [
        { id: 'acc-current', name: 'Everyday', type: 'checking', currency: 'USD', openingBalance: 100 },
        { id: 'acc-eur', name: 'Euro account', type: 'checking', currency: 'EUR', openingBalance: 200 }
      ],
      transactions: []
    });
    const result = primaryBalance(mixed);
    expect(result.total).toBe(100);
    expect(result.mixed).toBeTruthy();
    expect(result.otherCurrencies).toEqual(['EUR']);
  });
});

/* ============================================================
   Profile: display name across store operations
   ============================================================ */

describe('display name across onboarding paths', () => {
  test('choosing "start empty" preserves a name set moments earlier', () => {
    // "Start empty" only flips `onboarded`, via commit — it never replaces
    // the state — so a name committed just before must survive untouched.
    replaceState({
      ...createEmptyState(),
      preferences: { ...createEmptyState().preferences, displayName: 'Nina', onboarded: false }
    });
    commit((state) => ({ ...state, preferences: { ...state.preferences, onboarded: true } }));

    expect(getState().preferences.displayName).toBe('Nina');
    expect(getState().preferences.onboarded).toBe(true);
  });

  test('choosing demo data preserves a name set moments earlier', () => {
    replaceState({
      ...createEmptyState(),
      preferences: { ...createEmptyState().preferences, displayName: 'Nina', onboarded: false }
    });

    // Mirrors js/views/onboarding.js: read the name back out before the
    // demo state (which starts from a blank slate) replaces everything.
    const demo = buildDemoState({ displayName: getState().preferences.displayName });
    replaceState(demo);

    expect(getState().preferences.displayName).toBe('Nina');
    expect(getState().preferences.onboarded).toBe(true);
    expect(getState().transactions.length).toBeGreaterThan(0);
  });

  test('demo data with no name given still initialises cleanly', () => {
    const demo = buildDemoState();
    expect(demo.preferences.displayName).toBe('');
    expect(demo.preferences.onboarded).toBe(true);
  });

  test('editing the profile name in Settings updates the persisted state', () => {
    replaceState(createEmptyState());
    commit((state) => ({ ...state, preferences: { ...state.preferences, displayName: 'Kova' } }));
    expect(getState().preferences.displayName).toBe('Kova');

    commit((state) => ({ ...state, preferences: { ...state.preferences, displayName: 'Reza' } }));
    expect(getState().preferences.displayName).toBe('Reza');
  });
});

describe('display name in JSON backups', () => {
  test('a backup round-trip preserves the display name', () => {
    const state = {
      ...createEmptyState(),
      preferences: { ...createEmptyState().preferences, displayName: 'Nina', onboarded: true }
    };
    const result = readBackup(JSON.stringify(buildBackup(state)));
    expect(result.ok).toBeTruthy();
    expect(result.state.preferences.displayName).toBe('Nina');
  });

  test('a backup without a display name restores to an empty one, not a crash', () => {
    const backup = buildBackup(createEmptyState());
    delete backup.data.preferences.displayName;
    const result = readBackup(JSON.stringify(backup));
    expect(result.ok).toBeTruthy();
    expect(result.state.preferences.displayName).toBe('');
  });
});

describe('recurrence regressions', () => {
  test('annual equivalents use the original amount', () => {
    expect(yearlyEquivalent(100, 'yearly')).toBe(100);
    expect(yearlyEquivalent(1, 'weekly')).toBe(52);
  });
  test('a monthly schedule retains its day after February', () => {
    expect(occurrencesBetween({ nextDate: '2026-01-31', frequency: 'monthly' }, '2026-01-01', '2026-04-30'))
      .toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  });
});

describe('recurring end date',()=>{
  test('the final date is inclusive and later occurrences are omitted',()=>{
    expect(occurrencesBetween({nextDate:'2026-01-31',frequency:'monthly',endDate:'2026-03-31'},'2026-01-01','2026-05-01')).toEqual(['2026-01-31','2026-02-28','2026-03-31']);
  });
});

describe('advanced recurrence',()=>{
  test('two-month schedule preserves month-end anchor and amount estimate',()=>{
    const item={nextDate:'2024-01-31',frequency:'monthly',interval:2};
    expect(occurrencesBetween(item,'2024-01-01','2024-06-01')).toEqual(['2024-01-31','2024-03-31','2024-05-31']);
    expect(monthlyEquivalent(100,'monthly',2)).toBe(50);
  });
  test('old weekly schedule jumps into the requested window',()=>{
    expect(occurrencesBetween({nextDate:'2000-01-01',frequency:'weekly'},'2026-01-01','2026-01-07')).toEqual(['2026-01-03']);
  });
  test('overdue occurrences are visible, not automatically recorded',()=>{
    const s=fixture({transactions:[],recurringItems:[{id:'r-over',title:'Rent',type:'expense',amount:100,currency:'USD',frequency:'monthly',nextDate:'2026-01-15',active:true,categoryId:'cat-rent',accountId:'acc-current'}]});
    expect(overduePayments(s,'2026-03-01',90).map(r=>r.date)).toEqual(['2026-01-15','2026-02-15']);
    expect(s.transactions).toHaveLength(0);
  });
});
