/**
 * Analytics: time series, comparisons and category rankings.
 *
 * Everything here is a pure function of state, returning plain data. Chart
 * rendering lives in js/charts.js and only ever consumes these shapes, so the
 * two can change independently.
 */

import { ANALYTICS_PERIODS } from './config.js';
import { totalsFor } from './transactions.js';
import { getCategory } from './categories.js';
import {
  roundMoney,
  toMinor, fromMinor,
  safeDivide,
  currentMonthKey,
  monthRangeKeys,
  monthRange,
  monthShortLabel,
  monthLabel
} from './utils.js';

export function periodMonths(periodId) {
  const period = ANALYTICS_PERIODS.find((entry) => entry.id === periodId);
  return period ? period.months : 6;
}

export function periodLabel(periodId) {
  const period = ANALYTICS_PERIODS.find((entry) => entry.id === periodId);
  return period ? period.label : '6M';
}

/**
 * Per-month income/expense/net series, oldest month first.
 *
 * @returns {Array<{key, label, longLabel, income, expenses, net, savingsRate, count}>}
 */
export function monthlySeries(state, { months = 6, endKey = currentMonthKey() } = {}) {
  const keys = monthRangeKeys(endKey, months);
  const currency = state.preferences.currency;
  const startDay = state.preferences.monthStartDay;

  // One pass over transactions, bucketed by month, instead of a filter per month.
  const buckets = new Map(keys.map((key) => [key, []]));
  const bounds = keys.map((key) => ({ key, ...monthRange(key, startDay) }));
  const first = bounds[0];
  const last = bounds[bounds.length - 1];

  for (const tx of state.transactions) {
    if (tx.date < first.start || tx.date > last.end) continue;
    for (const bound of bounds) {
      if (tx.date >= bound.start && tx.date <= bound.end) {
        buckets.get(bound.key).push(tx);
        break;
      }
    }
  }

  return keys.map((key) => {
    const totals = totalsFor(buckets.get(key), currency);
    return {
      key,
      label: monthShortLabel(key),
      longLabel: monthLabel(key),
      income: totals.income,
      expenses: totals.expenses,
      net: totals.net,
      savingsRate: totals.savingsRate,
      count: totals.count
    };
  });
}

/** Totals across a whole period, plus the per-month average. */
export function periodTotals(series) {
  let incomeMinor = 0n;
  let expensesMinor = 0n;
  for (const point of series) {
    incomeMinor += toMinor(point.income);
    expensesMinor += toMinor(point.expenses);
  }
  const income=fromMinor(incomeMinor);
  const expenses=fromMinor(expensesMinor);
  const net=fromMinor(incomeMinor-expensesMinor);
  const months = Math.max(1, series.length);

  return {
    income,
    expenses,
    net,
    months,
    averageIncome: roundMoney(income / months),
    averageExpenses: roundMoney(expenses / months),
    averageNet: roundMoney(net / months),
    savingsRate: income > 0 ? safeDivide(net, income, 0) : 0
  };
}

/**
 * Change between the last two months of a series.
 * `percent` is null when the earlier month was zero — a jump from nothing is
 * not a percentage, and showing "+Infinity%" would be worse than showing none.
 */
export function monthOverMonth(series) {
  if (series.length < 2) return null;
  const previous = series[series.length - 2];
  const latest = series[series.length - 1];

  const delta = (now, before) => ({
    absolute: roundMoney(now - before),
    percent: before === 0 ? null : safeDivide(now - before, Math.abs(before), 0)
  });

  return {
    from: previous,
    to: latest,
    income: delta(latest.income, previous.income),
    expenses: delta(latest.expenses, previous.expenses),
    net: delta(latest.net, previous.net)
  };
}

/**
 * Category spending across a period.
 * @returns {{rows: Array, total: number}}
 */
export function categoryTotals(state, { months = 6, endKey = currentMonthKey(), type = 'expense', limit = 0 } = {}) {
  const keys = monthRangeKeys(endKey, months);
  const startDay = state.preferences.monthStartDay;
  const start = monthRange(keys[0], startDay).start;
  const end = monthRange(keys[keys.length - 1], startDay).end;
  const currency = state.preferences.currency;

  const totals = new Map();
  let grandTotal = 0;

  for (const tx of state.transactions) {
    if (tx.type !== type) continue;
    if (tx.currency !== currency) continue;
    if (tx.date < start || tx.date > end) continue;
    totals.set(tx.categoryId, (totals.get(tx.categoryId) || 0) + tx.amount);
    grandTotal += tx.amount;
  }
  grandTotal = roundMoney(grandTotal);

  let rows = [...totals.entries()]
    .map(([categoryId, amount]) => {
      const category = getCategory(state, categoryId);
      return {
        categoryId,
        name: category.name,
        color: category.color,
        icon: category.icon,
        amount: roundMoney(amount),
        share: safeDivide(amount, grandTotal, 0),
        monthlyAverage: roundMoney(amount / Math.max(1, months))
      };
    })
    .sort((a, b) => b.amount - a.amount);

  if (limit > 0) rows = rows.slice(0, limit);
  return { rows, total: grandTotal, start, end };
}

/** Savings-rate series, useful on its own as a trend line. */
export function savingsRateSeries(series) {
  return series.map((point) => ({
    key: point.key,
    label: point.label,
    value: point.savingsRate
  }));
}

/**
 * Lightweight, non-judgemental health indicators. These are arithmetic
 * summaries of the user's own numbers, not financial advice.
 */
export function healthMetrics(state, series) {
  const totals = periodTotals(series);
  const latest = series[series.length - 1] || { income: 0, expenses: 0, net: 0, savingsRate: 0 };

  // How many months of average spending the period's surplus would cover.
  const surplusMonths = roundMoney(safeDivide(totals.net, totals.averageExpenses, 0));
  const positiveMonths = series.filter((point) => point.net > 0).length;

  return {
    savingsRate: latest.savingsRate,
    averageSavingsRate: totals.savingsRate,
    averageExpenses: totals.averageExpenses,
    averageIncome: totals.averageIncome,
    surplusMonths: Math.max(0, surplusMonths),
    positiveMonths,
    totalMonths: series.length
  };
}

/**
 * A plain-language summary of a series. Charts are decorative without this;
 * it is rendered as visible text and read by screen readers.
 */
export function describeSeries(series, formatMoney, currency) {
  if (!series.length) return 'No data for this period yet.';

  const totals = periodTotals(series);
  const first = series[0];
  const last = series[series.length - 1];
  const direction = last.net > first.net ? 'improved' : last.net < first.net ? 'fallen' : 'held steady';

  return `Across ${series.length} months from ${first.longLabel} to ${last.longLabel}, `
    + `income totalled ${formatMoney(totals.income, currency)} and spending ${formatMoney(totals.expenses, currency)}, `
    + `leaving ${formatMoney(totals.net, currency)}. Monthly net has ${direction} over the period.`;
}
