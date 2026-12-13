/**
 * Monthly category budgets.
 *
 * Exactly one budget per category per month. `spent` always comes from the
 * transactions themselves, so editing or deleting a transaction updates every
 * budget figure without any bookkeeping.
 */

import { commit, getState } from './store.js';
import { spentInCategory } from './transactions.js';
import { getCategory } from './categories.js';
import { BUDGET_WARN_AT } from './config.js';
import { uid, roundMoney, safeDivide, isValidMonthKey, parseAmount } from './utils.js';

/**
 * @typedef {'normal'|'warn'|'over'} BudgetState
 */

/** Maps a usage ratio to a state. Text labels accompany colour everywhere. */
export function budgetState(ratio) {
  if (ratio > 1) return 'over';
  if (ratio >= BUDGET_WARN_AT) return 'warn';
  return 'normal';
}

export function budgetStateLabel(state) {
  if (state === 'over') return 'Over budget';
  if (state === 'warn') return 'Approaching limit';
  return 'On track';
}

export function budgetsForMonth(state, monthKey) {
  return state.budgets.filter((budget) => budget.month === monthKey);
}

export function findBudget(state, categoryId, monthKey) {
  return state.budgets.find((budget) => budget.categoryId === categoryId && budget.month === monthKey) || null;
}

/**
 * Everything a budget card needs.
 * @returns {{budget, category, allocated: number, spent: number, remaining: number,
 *   ratio: number, percentUsed: number, state: BudgetState, stateLabel: string}}
 */
export function evaluateBudget(state, budget) {
  const spent = spentInCategory(state, budget.categoryId, budget.month);
  const allocated = budget.limit;
  const remaining = roundMoney(allocated - spent);
  const ratio = safeDivide(spent, allocated, 0);
  const status = budgetState(ratio);

  return {
    budget,
    category: getCategory(state, budget.categoryId),
    allocated,
    spent,
    remaining,
    ratio,
    percentUsed: Math.round(ratio * 100),
    state: status,
    stateLabel: budgetStateLabel(status)
  };
}

/** All budgets for a month, most-used first. */
export function evaluateMonth(state, monthKey) {
  return budgetsForMonth(state, monthKey)
    .map((budget) => evaluateBudget(state, budget))
    .sort((a, b) => b.ratio - a.ratio);
}

/**
 * Roll-up across every budget in a month.
 * @returns {{allocated: number, spent: number, remaining: number, ratio: number,
 *   count: number, overCount: number, warnCount: number}}
 */
export function monthSummary(state, monthKey) {
  const rows = evaluateMonth(state, monthKey);
  let allocated = 0;
  let spent = 0;
  let overCount = 0;
  let warnCount = 0;

  for (const row of rows) {
    allocated += row.allocated;
    spent += row.spent;
    if (row.state === 'over') overCount += 1;
    else if (row.state === 'warn') warnCount += 1;
  }

  allocated = roundMoney(allocated);
  spent = roundMoney(spent);

  return {
    allocated,
    spent,
    remaining: roundMoney(allocated - spent),
    ratio: safeDivide(spent, allocated, 0),
    count: rows.length,
    overCount,
    warnCount
  };
}

/** Categories that do not yet have a budget in this month. */
export function availableCategories(state, monthKey, exceptCategoryId = null) {
  const taken = new Set(
    budgetsForMonth(state, monthKey)
      .map((budget) => budget.categoryId)
      .filter((id) => id !== exceptCategoryId)
  );
  return state.categories
    .filter((category) => category.kind === 'expense' && !taken.has(category.id))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/* ============================================================
   Validation and mutations
   ============================================================ */

export function validateBudget(input, state, { existingId = null } = {}) {
  const errors = {};

  const limit = parseAmount(input.limit);
  if (limit === null) {
    errors.limit = 'Enter a monthly limit, for example 400.';
  } else if (limit <= 0) {
    errors.limit = 'The limit must be greater than zero.';
  }

  if (!isValidMonthKey(input.month)) {
    errors.month = 'Choose a month.';
  }

  const category = state.categories.find((entry) => entry.id === input.categoryId);
  if (!category) {
    errors.categoryId = 'Choose a category.';
  } else if (category.kind !== 'expense') {
    errors.categoryId = 'Budgets apply to spending categories.';
  } else {
    const clash = findBudget(state, input.categoryId, input.month);
    if (clash && clash.id !== existingId) {
      errors.categoryId = `${category.name} already has a budget for this month.`;
    }
  }

  const ok = Object.keys(errors).length === 0;
  return {
    ok,
    errors,
    value: ok ? { categoryId: input.categoryId, month: input.month, limit: Math.abs(limit) } : null
  };
}

export function addBudget(values) {
  const now = new Date().toISOString();
  const budget = { id: uid('bud'), ...values, createdAt: now, updatedAt: now };
  commit((state) => ({ ...state, budgets: [...state.budgets, budget] }));
  return budget;
}

export function updateBudget(id, values) {
  commit((state) => ({
    ...state,
    budgets: state.budgets.map((budget) => (
      budget.id === id ? { ...budget, ...values, updatedAt: new Date().toISOString() } : budget
    ))
  }));
}

export function deleteBudget(id) {
  const removed = getState().budgets.find((budget) => budget.id === id) || null;
  commit((state) => ({ ...state, budgets: state.budgets.filter((budget) => budget.id !== id) }));
  return removed;
}

export function restoreBudget(budget) {
  if (!budget) return;
  commit((state) => {
    if (state.budgets.some((entry) => entry.id === budget.id)) return state;
    return { ...state, budgets: [...state.budgets, budget] };
  });
}

/**
 * Copies every budget from one month into another, skipping categories that
 * already have one. Returns how many were created.
 */
export function copyBudgets(fromMonth, toMonth) {
  const state = getState();
  const existing = new Set(budgetsForMonth(state, toMonth).map((budget) => budget.categoryId));
  const now = new Date().toISOString();

  const created = budgetsForMonth(state, fromMonth)
    .filter((budget) => !existing.has(budget.categoryId))
    .map((budget) => ({
      id: uid('bud'),
      categoryId: budget.categoryId,
      month: toMonth,
      limit: budget.limit,
      createdAt: now,
      updatedAt: now
    }));

  if (created.length) {
    commit((current) => ({ ...current, budgets: [...current.budgets, ...created] }));
  }
  return created.length;
}

/** Explicit one-time rollover: create next-month budgets only where missing. */
export function rolloverBudgets(fromMonth, toMonth) {
  if (!isValidMonthKey(fromMonth) || !isValidMonthKey(toMonth) || fromMonth >= toMonth) return 0;
  const state = getState();
  const existing = new Set(budgetsForMonth(state,toMonth).map(b=>b.categoryId));
  const now = new Date().toISOString();
  const created = budgetsForMonth(state,fromMonth).filter(b=>!existing.has(b.categoryId))
    .map(b=>({id:uid('bud'),categoryId:b.categoryId,month:toMonth,
      limit:roundMoney(b.limit+Math.max(0,evaluateBudget(state,b).remaining)),createdAt:now,updatedAt:now}));
  if(created.length) commit(s=>({...s,budgets:[...s.budgets,...created]}));
  return created.length;
}
