/**
 * Overview.
 *
 * Every figure on this screen is derived from state at render time. Changing
 * the selected month re-runs the whole derivation, so nothing can drift out of
 * step with the ledger.
 */

import { commit } from '../store.js';
import { el, icon, card, button, iconButton, emptyState, notice, progressBar } from '../ui.js';
import { cashflowChart, donutChart } from '../charts.js';
import {
  monthlyTotals,
  transactionsForMonth,
  categoryBreakdown,
  recentTransactions
} from '../transactions.js';
import { primaryBalance } from '../accounts.js';
import { getCategory } from '../categories.js';
import { evaluateMonth, monthSummary } from '../budgets.js';
import { upcomingPayments, monthlyTotals as recurringTotals } from '../recurring.js';
import { monthlySeries, healthMetrics } from '../analytics.js';
import { openTransactionForm } from '../forms.js';
import { buildHash } from '../router.js';
import {
  formatMoney,
  formatPercent,
  formatDate,
  monthLabel,
  addMonths,
  currentMonthKey,
  relativeDayLabel,
  parseISODate,
  safeDivide,
  roundMoney,
  pad2
} from '../utils.js';

const OWNER_NAME = 'Allahverdi';

function greeting() {
  const hour = new Date().getHours();
  if (hour < 5) return 'Still up';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

/* ============================================================
   Period selector
   ============================================================ */

function periodSelector(state, refresh) {
  const key = state.ui.currentMonth;
  const isCurrent = key === currentMonthKey();

  const go = (delta) => commit((current) => ({
    ...current,
    ui: { ...current.ui, currentMonth: addMonths(current.ui.currentMonth, delta) }
  }));

  return el('div', { className: 'period-bar' }, [
    iconButton('left', 'Previous month', () => { go(-1); refresh(); }),
    el('span', {
      className: 'period-bar__label',
      text: monthLabel(key, { long: false }),
      attrs: { 'aria-live': 'polite' }
    }),
    iconButton('right', 'Next month', () => { go(1); refresh(); }),
    isCurrent
      ? null
      : button('This month', {
          variant: 'ghost',
          small: true,
          onClick: () => {
            commit((current) => ({ ...current, ui: { ...current.ui, currentMonth: currentMonthKey() } }));
            refresh();
          }
        })
  ]);
}

/* ============================================================
   Stat tiles
   ============================================================ */

function statTile({ label, value, note = null, valueClass = '' }) {
  return el('article', { className: 'stat' }, [
    el('p', { className: 'stat__label', text: label }),
    el('p', { className: `stat__value num ${valueClass}`.trim(), text: value }),
    note ? el('p', { className: 'stat__note' }, note) : null
  ]);
}

function deltaNote(current, previous, currency) {
  if (previous === 0) {
    return [el('span', { className: 'text-3', text: 'No comparison for last month' })];
  }
  const change = safeDivide(current - previous, Math.abs(previous), 0);
  const direction = change > 0.001 ? 'up' : change < -0.001 ? 'down' : 'flat';
  const arrow = direction === 'up' ? 'trendUp' : direction === 'down' ? 'trendDown' : 'minus';

  return [
    el('span', { className: `delta delta--${direction}` }, [
      icon(arrow, { size: 13 }),
      el('span', { text: formatPercent(Math.abs(change), 1) })
    ]),
    el('span', { className: 'text-3', text: `vs ${formatMoney(previous, currency)} last month` })
  ];
}

/* ============================================================
   Sections
   ============================================================ */

function recentCard(state, refresh) {
  const rows = recentTransactions(state, 6);

  if (!rows.length) {
    return card({
      title: 'Recent transactions',
      body: emptyState({
        iconName: 'ledger',
        title: 'No transactions yet',
        text: 'Add your first transaction to start seeing where your money goes.',
        action: button('Add transaction', {
          variant: 'primary',
          iconName: 'plus',
          onClick: () => openTransactionForm({ onSaved: refresh })
        })
      })
    });
  }

  const list = el('div', { className: 'rows' }, rows.map((tx) => {
    const category = getCategory(state, tx.categoryId);
    return el('div', { className: 'row' }, [
      el('span', {
        className: 'cat-icon',
        style: { '--swatch': `var(--cat-${category.color})` },
        attrs: { 'aria-hidden': 'true' }
      }, [icon(category.icon, { size: 16 })]),
      el('span', { className: 'row__main' }, [
        el('span', { className: 'row__title', text: tx.title }),
        el('span', { className: 'row__meta' }, [
          el('span', { text: category.name }),
          el('span', { className: 'dot', text: '·' }),
          el('span', { text: formatDate(tx.date) })
        ])
      ]),
      el('span', { className: 'row__end' }, [
        el('span', {
          className: `row__amount ${tx.type === 'income' ? 'amount--in' : ''}`.trim(),
          text: formatMoney(tx.type === 'income' ? tx.amount : -tx.amount, tx.currency, { signed: true })
        })
      ])
    ]);
  }));

  return card({
    title: 'Recent transactions',
    actions: el('a', { className: 'link', href: buildHash('/transactions'), text: 'View all' }),
    body: list,
    flush: true
  });
}

function upcomingCard(state, refresh) {
  const rows = upcomingPayments(state).filter((row) => !row.paid).slice(0, 6);

  if (!rows.length) {
    return card({
      title: 'Upcoming payments',
      body: emptyState({
        iconName: 'calendar',
        title: 'Nothing due in the next 30 days',
        text: 'Recurring bills and subscriptions you add will appear here.'
      })
    });
  }

  const list = el('div', {}, rows.map((row) => {
    const date = parseISODate(row.date);
    const dueSoon = row.daysAway <= 3;

    return el('div', { className: 'upcoming__item' }, [
      el('span', {
        className: `datechip${dueSoon ? ' datechip--due' : ''}`,
        attrs: { 'aria-hidden': 'true' }
      }, [
        el('span', {
          className: 'datechip__mon',
          text: date ? new Intl.DateTimeFormat(undefined, { month: 'short' }).format(date) : '—'
        }),
        el('span', { className: 'datechip__day', text: date ? pad2(date.getDate()) : '' })
      ]),
      el('span', { className: 'row__main' }, [
        el('span', { className: 'row__title', text: row.item.title }),
        el('span', { className: 'row__meta', text: relativeDayLabel(row.date) })
      ]),
      el('span', {
        className: `row__amount ${row.item.type === 'income' ? 'amount--in' : ''}`.trim(),
        text: formatMoney(
          row.item.type === 'income' ? row.item.amount : -row.item.amount,
          row.item.currency,
          { signed: true }
        )
      })
    ]);
  }));

  return card({
    title: 'Upcoming payments',
    actions: el('a', { className: 'link', href: buildHash('/recurring'), text: 'Manage' }),
    body: list,
    flush: true
  });
}

function budgetCard(state, refresh) {
  const key = state.ui.currentMonth;
  const rows = evaluateMonth(state, key).slice(0, 5);
  const summary = monthSummary(state, key);
  const currency = state.preferences.currency;

  if (!rows.length) {
    return card({
      title: 'Budget progress',
      body: emptyState({
        iconName: 'wallet',
        title: `No budgets for ${monthLabel(key)}`,
        text: 'Set a monthly limit on a category to track it here.',
        action: el('a', { className: 'btn btn--secondary', href: buildHash('/budgets'), text: 'Set up budgets' })
      })
    });
  }

  const list = el('div', { className: 'budget-mini' }, rows.map((row) => el('div', { className: 'budget-mini__item' }, [
    el('div', { className: 'meter-line' }, [
      el('span', { className: 'inline' }, [
        el('span', { className: 'swatch', style: { '--swatch': `var(--cat-${row.category.color})` } }),
        el('span', { text: row.category.name })
      ]),
      el('span', { className: 'text-xs text-2 num', text: `${formatMoney(row.spent, currency)} / ${formatMoney(row.allocated, currency)}` })
    ]),
    progressBar(row.ratio, row.state, {
      label: `${row.category.name}: ${row.percentUsed}% of budget used — ${row.stateLabel}`
    }),
    row.state !== 'normal'
      ? el('p', { className: 'text-xs' }, [
          el('span', { className: `chip chip--${row.state === 'over' ? 'over' : 'warn'}` }, [
            icon('alert', { size: 11 }),
            el('span', { text: row.stateLabel })
          ])
        ])
      : null
  ])));

  return card({
    title: 'Budget progress',
    actions: el('a', { className: 'link', href: buildHash('/budgets'), text: 'All budgets' }),
    body: [
      el('p', {
        className: 'text-sm text-2 mt-2',
        text: `${formatMoney(summary.spent, currency)} of ${formatMoney(summary.allocated, currency)} spent `
          + `across ${summary.count} ${summary.count === 1 ? 'budget' : 'budgets'}.`
      }),
      el('div', { className: 'mt-4' }, [list])
    ]
  });
}

function healthCard(state, series) {
  const currency = state.preferences.currency;
  const metrics = healthMetrics(state, series);
  const recurring = recurringTotals(state);
  const fixedShare = safeDivide(recurring.expense, metrics.averageIncome, 0);

  const items = [
    {
      name: 'Savings rate this month',
      value: formatPercent(metrics.savingsRate, 1),
      note: `Average ${formatPercent(metrics.averageSavingsRate, 1)} over ${metrics.totalMonths} months.`
    },
    {
      name: 'Months in surplus',
      value: `${metrics.positiveMonths} of ${metrics.totalMonths}`,
      note: 'Months where income covered spending.'
    },
    {
      name: 'Fixed commitments',
      value: formatMoney(recurring.expense, currency),
      note: metrics.averageIncome > 0
        ? `Recurring bills equal ${formatPercent(fixedShare, 0)} of average monthly income.`
        : 'Recurring bills per month.'
    },
    {
      name: 'Typical monthly spending',
      value: formatMoney(metrics.averageExpenses, currency),
      note: `Averaged over the last ${metrics.totalMonths} months.`
    }
  ];

  return card({
    title: 'Financial health',
    body: el('div', { className: 'health' }, items.map((item) => el('div', { className: 'health__item' }, [
      el('div', { className: 'health__top' }, [
        el('span', { className: 'health__name', text: item.name }),
        el('span', { className: 'health__value num', text: item.value })
      ]),
      el('p', { className: 'health__note', text: item.note })
    ])))
  });
}

/* ============================================================
   View
   ============================================================ */

export function render({ state, refresh, isMobile }) {
  const key = state.ui.currentMonth;
  const currency = state.preferences.currency;

  const totals = monthlyTotals(state, key);
  const previous = monthlyTotals(state, addMonths(key, -1));
  const balance = primaryBalance(state);
  const monthTransactions = transactionsForMonth(state, key);
  const breakdown = categoryBreakdown(state, monthTransactions, { type: 'expense', limit: 5 });
  const series = monthlySeries(state, { months: isMobile ? 5 : 8, endKey: key });

  const savings = roundMoney(totals.net);

  const view = el('div', { className: 'stack' }, [
    /* ---- Header ---- */
    el('header', { className: 'page-head' }, [
      el('div', { className: 'page-head__text' }, [
        el('h1', { className: 'greeting', text: `${greeting()}, ${OWNER_NAME}` }),
        el('p', { className: 'page-head__sub', text: 'Understand where your money goes. Plan what comes next.' })
      ]),
      el('div', { className: 'page-head__actions' }, [
        periodSelector(state, refresh),
        button('Add transaction', {
          variant: 'primary',
          iconName: 'plus',
          onClick: () => openTransactionForm({ onSaved: refresh })
        })
      ])
    ]),

    /* ---- Mixed-currency warning ---- */
    balance.mixed || totals.excludedCount > 0
      ? notice(
          `Totals below cover ${currency} only. `
          + `${totals.excludedCount > 0 ? `${totals.excludedCount} transaction${totals.excludedCount === 1 ? '' : 's'} in ` : 'Accounts in '}`
          + `${(totals.excludedCurrencies.length ? totals.excludedCurrencies : balance.otherCurrencies).join(', ')} `
          + 'are shown separately, because Finora does not convert between currencies.',
          { variant: 'warn', iconName: 'alert', title: 'Multiple currencies' }
        )
      : null,

    /* ---- KPI row ---- */
    el('div', { className: 'grid grid--kpi' }, [
      statTile({
        label: 'Total balance',
        value: formatMoney(balance.total, currency),
        note: [el('span', { className: 'text-3', text: `Across ${balance.accounts.length} ${balance.accounts.length === 1 ? 'account' : 'accounts'}` })]
      }),
      statTile({
        label: 'Income',
        value: formatMoney(totals.income, currency),
        valueClass: 'dash-stat__value--in',
        note: deltaNote(totals.income, previous.income, currency)
      }),
      statTile({
        label: 'Spending',
        value: formatMoney(totals.expenses, currency),
        valueClass: 'dash-stat__value--out',
        note: deltaNote(totals.expenses, previous.expenses, currency)
      }),
      statTile({
        label: 'Saved this month',
        value: formatMoney(savings, currency),
        note: [
          el('span', {
            className: totals.savingsRate >= 0 ? 'text-pos' : 'text-neg',
            text: `${formatPercent(totals.savingsRate, 1)} of income`
          })
        ]
      })
    ]),

    /* ---- Cashflow + breakdown ---- */
    el('div', { className: 'grid grid--split' }, [
      card({
        title: 'Cashflow',
        actions: el('a', { className: 'link', href: buildHash('/analytics'), text: 'Analytics' }),
        body: cashflowChart({
          series,
          currency,
          width: isMobile ? 380 : 700,
          height: isMobile ? 200 : 240,
          caption: 'Income and spending by month'
        })
      }),
      card({
        title: 'Spending breakdown',
        body: breakdown.rows.length
          ? el('div', { className: 'breakdown' }, [
              donutChart({
                rows: breakdown.rows,
                total: breakdown.total,
                currency,
                size: 168,
                centreLabel: 'Total spent'
              }),
              el('div', { className: 'breakdown__list' }, breakdown.rows.map((row) => el('div', { className: 'breakdown__item' }, [
                el('span', { className: 'swatch', style: { '--swatch': `var(--cat-${row.color})` } }),
                el('span', { className: 'breakdown__name', text: row.name }),
                el('span', { className: 'breakdown__figures' }, [
                  el('span', { className: 'breakdown__pct', text: formatPercent(row.share, 0) }),
                  el('span', { className: 'breakdown__amount', text: formatMoney(row.amount, currency) })
                ])
              ])))
            ])
          : emptyState({
              iconName: 'chart',
              title: `Nothing spent in ${monthLabel(key)}`,
              text: 'Spending you record will be grouped by category here.'
            })
      })
    ]),

    /* ---- Recent + upcoming ---- */
    el('div', { className: 'grid grid--split' }, [
      recentCard(state, refresh),
      upcomingCard(state, refresh)
    ]),

    /* ---- Budgets + health ---- */
    el('div', { className: 'grid grid--halves' }, [
      budgetCard(state, refresh),
      healthCard(state, series)
    ])
  ]);

  return view;
}
