/**
 * Transaction querying, aggregation and CRUD.
 *
 * The selectors are pure functions over `state` so they can be unit-tested
 * and reused by the dashboard, the ledger and analytics without duplication.
 */

import { commit, getState } from './store.js';
import { getCategory } from './categories.js';
import { getAccount } from './accounts.js';
import { TX_TYPES } from './config.js';
import {
  uid,
  roundMoney,
  toMinor, fromMinor,
  matchesQuery,
  normalizeText,
  isValidISODate,
  monthRange,
  monthKeyForDate,
  safeDivide,
  parseAmount
} from './utils.js';

/* ============================================================
   Filtering
   ============================================================ */

export const EMPTY_FILTERS = Object.freeze({
  query: '',
  from: '',
  to: '',
  categoryId: '',
  accountId: '',
  type: 'all',
  recurring: 'all'
});

/**
 * @param {object} state
 * @param {Partial<typeof EMPTY_FILTERS>} filters
 * @returns {Array} matching transactions, unsorted
 */
export function filterTransactions(state, filters = {}) {
  const {
    query = '', from = '', to = '',
    categoryId = '', accountId = '',
    type = 'all', recurring = 'all'
  } = filters;

  const needle = normalizeText(query);
  const hasFrom = isValidISODate(from);
  const hasTo = isValidISODate(to);

  return state.transactions.filter((tx) => {
    if (type !== 'all' && tx.type !== type) return false;
    if (categoryId && tx.categoryId !== categoryId) return false;
    if (accountId && tx.accountId !== accountId) return false;
    if (hasFrom && tx.date < from) return false;
    if (hasTo && tx.date > to) return false;

    if (recurring === 'recurring' && !tx.recurringId) return false;
    if (recurring === 'oneoff' && tx.recurringId) return false;

    if (needle) {
      // Titles, notes and the category name are searchable. Plain substring
      // matching on normalised text — user input is never made into a RegExp.
      const category = getCategory(state, tx.categoryId);
      const haystack = `${tx.title} ${tx.notes || ''} ${category.name}`;
      if (!matchesQuery(haystack, query)) return false;
    }
    return true;
  });
}

/* ============================================================
   Sorting
   ============================================================ */

export const SORT_KEYS = ['date', 'amount', 'title', 'category'];

/**
 * Stable sort. Ties on the primary key fall back to date then id so the
 * order never jitters between renders.
 */
export function sortTransactions(state, list, key = 'date', direction = 'desc') {
  const sign = direction === 'asc' ? 1 : -1;
  const sorted = [...list];

  sorted.sort((a, b) => {
    let result = 0;
    switch (key) {
      case 'amount':
        result = a.amount - b.amount;
        break;
      case 'title':
        result = normalizeText(a.title).localeCompare(normalizeText(b.title));
        break;
      case 'category':
        result = normalizeText(getCategory(state, a.categoryId).name)
          .localeCompare(normalizeText(getCategory(state, b.categoryId).name));
        break;
      case 'date':
      default:
        result = a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
        break;
    }
    if (result !== 0) return result * sign;
    if (a.date !== b.date) return (a.date < b.date ? -1 : 1) * sign;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return sorted;
}

/* ============================================================
   Aggregation
   ============================================================ */

/**
 * Transactions belonging to one financial month, honouring `monthStartDay`.
 */
export function transactionsForMonth(state, key) {
  const { start, end } = monthRange(key, state.preferences.monthStartDay);
  if (!start || !end) return [];
  return state.transactions.filter((tx) => tx.date >= start && tx.date <= end);
}

/**
 * Income, expenses and savings for a set of transactions in one currency.
 * Transactions in other currencies are counted but never summed in.
 *
 * @returns {{income: number, expenses: number, net: number, savingsRate: number,
 *   count: number, excludedCount: number, excludedCurrencies: string[], currency: string}}
 */
export function totalsFor(transactions, currency) {
  let incomeMinor = 0n;
  let expensesMinor = 0n;
  let count = 0;
  let excludedCount = 0;
  const excludedCurrencies = new Set();

  for (const tx of transactions) {
    if (tx.currency !== currency) {
      excludedCount += 1;
      excludedCurrencies.add(tx.currency);
      continue;
    }
    count += 1;
    if (tx.type === 'income') incomeMinor += toMinor(tx.amount);
    else expensesMinor += toMinor(tx.amount);
  }

  const income = fromMinor(incomeMinor);
  const expenses = fromMinor(expensesMinor);
  const net = fromMinor(incomeMinor-expensesMinor);

  return {
    income,
    expenses,
    net,
    // Savings rate is undefined without income; report 0 rather than NaN.
    savingsRate: income > 0 ? safeDivide(net, income, 0) : 0,
    count,
    excludedCount,
    excludedCurrencies: [...excludedCurrencies],
    currency
  };
}

export function monthlyTotals(state, key) {
  return totalsFor(transactionsForMonth(state, key), state.preferences.currency);
}

/**
 * Expense totals per category, largest first.
 * @returns {Array<{categoryId, name, color, amount, share}>}
 */
export function categoryBreakdown(state, transactions, { type = 'expense', limit = 0 } = {}) {
  const currency = state.preferences.currency;
  const totals = new Map();
  let grandMinor = 0n;

  for (const tx of transactions) {
    if (tx.type !== type || tx.currency !== currency) continue;
    totals.set(tx.categoryId, (totals.get(tx.categoryId) || 0n) + toMinor(tx.amount));
    grandMinor += toMinor(tx.amount);
  }
  const grandTotal = fromMinor(grandMinor);

  const rows = [...totals.entries()]
    .map(([categoryId, minor]) => {
      const amount=fromMinor(minor);
      const category = getCategory(state, categoryId);
      return {
        categoryId,
        name: category.name,
        color: category.color,
        icon: category.icon,
        amount,
        share: safeDivide(amount, grandTotal, 0)
      };
    })
    .sort((a, b) => b.amount - a.amount);

  if (limit > 0 && rows.length > limit) {
    const head = rows.slice(0, limit);
    const tail = rows.slice(limit);
    const otherAmount = roundMoney(tail.reduce((total, row) => total + row.amount, 0));
    head.push({
      categoryId: '__other__',
      name: `Other (${tail.length})`,
      color: 8,
      icon: 'dots',
      amount: otherAmount,
      share: safeDivide(otherAmount, grandTotal, 0)
    });
    return { rows: head, total: grandTotal };
  }

  return { rows, total: grandTotal };
}

export function recentTransactions(state, count = 5) {
  return sortTransactions(state, state.transactions, 'date', 'desc').slice(0, count);
}

/** Groups a sorted list by date for day-headed mobile lists. */
export function groupByDate(list) {
  const groups = [];
  let current = null;
  for (const tx of list) {
    if (!current || current.date !== tx.date) {
      current = { date: tx.date, items: [] };
      groups.push(current);
    }
    current.items.push(tx);
  }
  return groups;
}

/** How much has been spent against one category inside one financial month. */
export function spentInCategory(state, categoryId, key) {
  const currency = state.preferences.currency;
  const { start, end } = monthRange(key, state.preferences.monthStartDay);
  let total = 0n;
  for (const tx of state.transactions) {
    if (tx.type !== 'expense') continue;
    if (tx.categoryId !== categoryId) continue;
    if (tx.currency !== currency) continue;
    if (tx.date < start || tx.date > end) continue;
    total += toMinor(tx.amount);
  }
  return fromMinor(total);
}

/** Financial-month key a transaction falls into. */
export function monthKeyOf(state, tx) {
  return monthKeyForDate(tx.date, state.preferences.monthStartDay);
}

/* ============================================================
   Validation
   ============================================================ */

/**
 * Validates raw form input.
 * @returns {{ok: boolean, errors: Record<string,string>, value: object|null}}
 */
export function validateTransaction(input, state) {
  const errors = {};

  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title) {
    errors.title = 'Give this transaction a name.';
  } else if (title.length < 2) {
    errors.title = 'Use at least two characters.';
  }

  const amount = parseAmount(input.amount);
  if (amount === null) {
    errors.amount = 'Enter an amount, for example 24.90.';
  } else if (amount <= 0) {
    errors.amount = 'The amount must be greater than zero.';
  }

  if (!TX_TYPES.includes(input.type)) {
    errors.type = 'Choose income or expense.';
  }

  if (!isValidISODate(input.date)) {
    errors.date = 'Choose a valid date.';
  }

  if (!state.categories.some((category) => category.id === input.categoryId)) {
    errors.categoryId = 'Choose a category.';
  }

  if (!state.accounts.some((account) => account.id === input.accountId)) {
    errors.accountId = 'Choose an account.';
  }

  const ok = Object.keys(errors).length === 0;
  return {
    ok,
    errors,
    value: ok
      ? {
          title,
          amount: Math.abs(amount),
          type: input.type,
          date: input.date,
          categoryId: input.categoryId,
          accountId: input.accountId,
          currency: input.currency || state.preferences.currency,
          notes: typeof input.notes === 'string' ? input.notes.trim() : ''
        }
      : null
  };
}

/* ============================================================
   Mutations
   ============================================================ */

export function addTransaction(values) {
  const now = new Date().toISOString();
  const transaction = {
    id: uid('tx'),
    recurringId: null,
    notes: '',
    ...values,
    amount: roundMoney(Math.abs(values.amount)),
    createdAt: now,
    updatedAt: now
  };

  commit((state) => ({
    ...state,
    transactions: [transaction, ...state.transactions]
  }));

  return transaction;
}

export function isDebtInterest(state,id){return (state.debts||[]).some(d=>(d.payments||[]).some(p=>p.interestTransactionId===id));}

export function updateTransaction(id, values) {
  if(isDebtInterest(getState(),id))return null;
  let updated = null;
  commit((state) => ({
    ...state,
    transactions: state.transactions.map((tx) => {
      if (tx.id !== id) return tx;
      updated = {
        ...tx,
        ...values,
        amount: values.amount === undefined ? tx.amount : roundMoney(Math.abs(values.amount)),
        updatedAt: new Date().toISOString()
      };
      return updated;
    })
  }));
  return updated;
}

/** Removes a transaction and returns it, so the caller can offer an undo. */
export function deleteTransaction(id) {
  if(isDebtInterest(getState(),id))return null;
  const removed = getState().transactions.find((tx) => tx.id === id) || null;
  if (!removed) return null;

  commit((state) => ({
    ...state,
    transactions: state.transactions.filter((tx) => tx.id !== id)
  }));

  return removed;
}

/** Puts a previously deleted transaction back, preserving its id and order. */
export function restoreTransaction(transaction) {
  if (!transaction) return;
  commit((state) => {
    if (state.transactions.some((tx) => tx.id === transaction.id)) return state;
    return { ...state, transactions: [transaction, ...state.transactions] };
  });
}

export function addTransactions(list) {
  if (!list.length) return 0;
  commit((state) => ({
    ...state,
    transactions: [...list, ...state.transactions]
  }));
  return list.length;
}

/** Human-readable one-line summary, used by toasts and the live region. */
export function describeTransaction(state, tx) {
  const category = getCategory(state, tx.categoryId);
  const account = getAccount(state, tx.accountId);
  return `${tx.title} · ${category.name} · ${account.name}`;
}
