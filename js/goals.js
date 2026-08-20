/**
 * Savings goals.
 *
 * A goal is a target amount, an amount saved so far and — optionally — a
 * deadline. Goals without a deadline are first-class: they simply have no
 * "months remaining" and no required monthly contribution.
 */

import { commit, getState } from './store.js';
import {
  uid,
  roundMoney,
  clamp,
  safeDivide,
  todayISO,
  isValidISODate,
  parseISODate,
  daysBetween,
  parseAmount
} from './utils.js';

/**
 * Whole calendar months from one date to another.
 *
 * Counting whole months rather than dividing by an average month length keeps
 * the answer intuitive: 1 May to 1 August is three months, not the 3.02 that
 * a 30.44-day average produces and then rounds up to four.
 */
function wholeMonthsBetween(fromISO, toISO) {
  const from = parseISODate(fromISO);
  const to = parseISODate(toISO);
  if (!from || !to) return 0;

  let months = (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
  // A target earlier in the month than today has not completed that month.
  if (to.getDate() < from.getDate()) months -= 1;
  return months;
}

/**
 * @returns {{
 *   goal: object, progress: number, percent: number, remaining: number,
 *   complete: boolean, hasDeadline: boolean, overdue: boolean,
 *   monthsRemaining: number|null, daysRemaining: number|null,
 *   suggestedMonthly: number|null
 * }}
 */
export function evaluateGoal(goal, fromISO = todayISO()) {
  const target = goal.targetAmount > 0 ? goal.targetAmount : 0;
  const current = Math.max(0, goal.currentAmount || 0);
  const progress = clamp(safeDivide(current, target, 0), 0, 1);
  const remaining = roundMoney(Math.max(0, target - current));
  const complete = target > 0 && current >= target;

  const hasDeadline = isValidISODate(goal.targetDate);
  let daysRemaining = null;
  let monthsRemaining = null;
  let overdue = false;
  let suggestedMonthly = null;

  if (hasDeadline) {
    daysRemaining = daysBetween(fromISO, goal.targetDate);
    overdue = daysRemaining < 0 && !complete;
    monthsRemaining = Math.max(0, wholeMonthsBetween(fromISO, goal.targetDate));

    if (!complete) {
      // With the deadline gone or imminent, the whole remainder is due now.
      suggestedMonthly = monthsRemaining > 0
        ? roundMoney(remaining / monthsRemaining)
        : remaining;
    } else {
      suggestedMonthly = 0;
    }
  }

  return {
    goal,
    progress,
    percent: Math.round(progress * 100),
    remaining,
    complete,
    hasDeadline,
    overdue,
    daysRemaining,
    monthsRemaining,
    suggestedMonthly
  };
}

export function evaluateAll(state, fromISO = todayISO()) {
  return state.goals
    .map((goal) => evaluateGoal(goal, fromISO))
    .sort((a, b) => {
      // Unfinished goals first, then by nearest deadline, then by progress.
      if (a.complete !== b.complete) return a.complete ? 1 : -1;
      if (a.hasDeadline !== b.hasDeadline) return a.hasDeadline ? -1 : 1;
      if (a.hasDeadline && b.hasDeadline && a.goal.targetDate !== b.goal.targetDate) {
        return a.goal.targetDate < b.goal.targetDate ? -1 : 1;
      }
      return b.progress - a.progress;
    });
}

/** Portfolio-level roll-up, in the default currency only. */
export function goalsSummary(state) {
  const currency = state.preferences.currency;
  const included = state.goals.filter((goal) => goal.currency === currency);

  let target = 0;
  let saved = 0;
  let complete = 0;

  for (const goal of included) {
    target += goal.targetAmount;
    saved += Math.min(goal.currentAmount, goal.targetAmount);
    if (goal.currentAmount >= goal.targetAmount) complete += 1;
  }

  target = roundMoney(target);
  saved = roundMoney(saved);

  return {
    currency,
    target,
    saved,
    remaining: roundMoney(Math.max(0, target - saved)),
    progress: clamp(safeDivide(saved, target, 0), 0, 1),
    count: included.length,
    complete,
    excluded: state.goals.length - included.length
  };
}

/* ============================================================
   Validation and mutations
   ============================================================ */

export function validateGoal(input) {
  const errors = {};

  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name) errors.name = 'Give this goal a name.';
  else if (name.length < 2) errors.name = 'Use at least two characters.';

  const targetAmount = parseAmount(input.targetAmount);
  if (targetAmount === null) errors.targetAmount = 'Enter a target amount.';
  else if (targetAmount <= 0) errors.targetAmount = 'The target must be greater than zero.';

  const currentAmount = input.currentAmount === '' || input.currentAmount === undefined
    ? 0
    : parseAmount(input.currentAmount);
  if (currentAmount === null) errors.currentAmount = 'Enter a number, or leave this empty.';
  else if (currentAmount < 0) errors.currentAmount = 'Saved so far cannot be negative.';

  // A deadline is optional, but a supplied one must be real.
  const hasDate = typeof input.targetDate === 'string' && input.targetDate !== '';
  if (hasDate && !isValidISODate(input.targetDate)) {
    errors.targetDate = 'Choose a valid date, or leave this empty.';
  }

  const ok = Object.keys(errors).length === 0;
  return {
    ok,
    errors,
    value: ok
      ? {
          name,
          targetAmount,
          currentAmount: currentAmount || 0,
          targetDate: hasDate ? input.targetDate : null,
          currency: input.currency
        }
      : null
  };
}

export function addGoal(values) {
  const now = new Date().toISOString();
  const goal = {
    id: uid('goal'),
    currentAmount: 0,
    targetDate: null,
    ...values,
    createdAt: now,
    updatedAt: now
  };
  commit((state) => ({ ...state, goals: [...state.goals, goal] }));
  return goal;
}

export function updateGoal(id, values) {
  commit((state) => ({
    ...state,
    goals: state.goals.map((goal) => (
      goal.id === id ? { ...goal, ...values, updatedAt: new Date().toISOString() } : goal
    ))
  }));
}

export function deleteGoal(id) {
  const removed = getState().goals.find((goal) => goal.id === id) || null;
  commit((state) => ({ ...state, goals: state.goals.filter((goal) => goal.id !== id) }));
  return removed;
}

export function restoreGoal(goal) {
  if (!goal) return;
  commit((state) => {
    if (state.goals.some((entry) => entry.id === goal.id)) return state;
    return { ...state, goals: [...state.goals, goal] };
  });
}

/**
 * Adds to (or, with a negative amount, subtracts from) a goal's balance.
 * The balance is never allowed below zero.
 * @returns {number|null} the new balance, or null when the goal is gone
 */
export function addContribution(id, amount) {
  const value = parseAmount(amount);
  if (value === null || value === 0) return null;

  let next = null;
  commit((state) => ({
    ...state,
    goals: state.goals.map((goal) => {
      if (goal.id !== id) return goal;
      next = roundMoney(Math.max(0, goal.currentAmount + value));
      return { ...goal, currentAmount: next, updatedAt: new Date().toISOString() };
    })
  }));
  return next;
}

/** Human-readable deadline description used in cards and screen-reader text. */
export function describeDeadline(evaluation) {
  if (!evaluation.hasDeadline) return 'No deadline';
  if (evaluation.complete) return 'Reached';
  if (evaluation.overdue) return `Overdue by ${Math.abs(evaluation.daysRemaining)} days`;
  if (evaluation.monthsRemaining === 0) return 'Due this month';
  if (evaluation.monthsRemaining === 1) return '1 month left';
  return `${evaluation.monthsRemaining} months left`;
}

/** Guards against a target date in the past being offered by the form. */
export function isPastDate(iso) {
  const date = parseISODate(iso);
  if (!date) return false;
  return iso < todayISO();
}
