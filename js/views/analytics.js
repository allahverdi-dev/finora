import { t } from '../i18n.js';
/**
 * Analytics.
 *
 * Charts here are illustrations of numbers that are also stated in words and
 * in a table. If every SVG failed to paint, the screen would still answer the
 * questions it is asking.
 */

import { commit } from '../store.js';
import { el, card, button, segmented, emptyState, notice } from '../ui.js';
import { cashflowChart, lineChart, rankedBars } from '../charts.js';
import {
  monthlySeries,
  periodTotals,
  monthOverMonth,
  categoryTotals,
  savingsRateSeries,
  periodMonths,
  describeSeries
} from '../analytics.js';
import { ANALYTICS_PERIODS } from '../config.js';
import { openTransactionForm } from '../forms.js';
import { buildHash } from '../router.js';
import { formatMoney, formatPercent } from '../utils.js';

function deltaCell(delta, currency, { invert = false } = {}) {
  if (!delta) return el('span', { className: 'text-3', text: '—' });

  const raw = delta.absolute;
  // For spending, an increase is the unwelcome direction.
  const good = invert ? raw < 0 : raw > 0;
  const flat = Math.abs(raw) < 0.005;
  const className = flat ? 'delta delta--flat' : `delta delta--${good ? 'up' : 'down'}`;

  const percentText = delta.percent === null ? '' : ` (${formatPercent(Math.abs(delta.percent), 1)})`;

  return el('span', { className }, [
    el('span', { text: `${formatMoney(raw, currency, { signed: true })}${percentText}` })
  ]);
}

export function render({ state, refresh, isMobile }) {
  const currency = state.preferences.currency;
  const periodId = state.ui.analyticsPeriod;
  const months = periodMonths(periodId);

  const series = monthlySeries(state, { months });
  const totals = periodTotals(series);
  const mom = monthOverMonth(series);
  const categories = categoryTotals(state, { months, limit: 8 });

  const hasData = series.some((point) => point.count > 0);

  const periodControl = segmented(
    ANALYTICS_PERIODS.map((period) => ({ id: period.id, label: period.label })),
    periodId,
    (id) => {
      commit((current) => ({ ...current, ui: { ...current.ui, analyticsPeriod: id } }));
      refresh();
    },
    { label: 'Period' }
  );

  const header = el('header', { className: 'page-head' }, [
    el('div', { className: 'page-head__text' }, [
      el('p', { className: 'page-head__eyebrow', text: t('Insights') }),
      el('h1', { className: 'page-head__title', text: t('Analytics') }),
      el('p', {
        className: 'page-head__sub',
        text: `Income, spending and savings across the last ${months} ${months === 1 ? 'month' : 'months'}.`
      })
    ]),
    el('div', { className: 'page-head__actions' }, [periodControl])
  ]);

  if (!hasData) {
    return el('div', { className: 'stack' }, [
      header,
      card({
        body: emptyState({
          iconName: 'chart',
          title: 'Not enough history yet',
          text: 'Analytics builds on your transactions. Record a few — or load the demo data from Settings — '
            + 'and trends will appear here.',
          action: el('div', { className: 'inline' }, [
            button('Add transaction', {
              variant: 'primary',
              iconName: 'plus',
              onClick: () => openTransactionForm({ onSaved: refresh })
            }),
            el('a', { className: 'btn btn--secondary', href: buildHash('/settings'), text: 'Open settings' })
          ])
        })
      })
    ]);
  }

  return el('div', { className: 'stack' }, [
    header,

    el('div', { className: 'grid grid--kpi' }, [
      el('article', { className: 'stat' }, [
        el('p', { className: 'stat__label', text: `Income · ${periodId}` }),
        el('p', { className: 'stat__value num text-pos', text: formatMoney(totals.income, currency) }),
        el('p', { className: 'stat__note', text: `${formatMoney(totals.averageIncome, currency)} a month on average` })
      ]),
      el('article', { className: 'stat' }, [
        el('p', { className: 'stat__label', text: `Spending · ${periodId}` }),
        el('p', { className: 'stat__value num', text: formatMoney(totals.expenses, currency) }),
        el('p', { className: 'stat__note', text: `${formatMoney(totals.averageExpenses, currency)} a month on average` })
      ]),
      el('article', { className: 'stat' }, [
        el('p', { className: 'stat__label', text: 'Net cashflow' }),
        el('p', {
          className: `stat__value num ${totals.net < 0 ? 'text-neg' : ''}`.trim(),
          text: formatMoney(totals.net, currency, { signed: true })
        }),
        el('p', { className: 'stat__note', text: `${formatMoney(totals.averageNet, currency, { signed: true })} a month` })
      ]),
      el('article', { className: 'stat' }, [
        el('p', { className: 'stat__label', text: 'Savings rate' }),
        el('p', { className: 'stat__value num', text: formatPercent(totals.savingsRate, 1) }),
        el('p', { className: 'stat__note', text: 'Share of income not spent' })
      ])
    ]),

    card({
      title: 'Cashflow and net income',
      body: cashflowChart({
        series,
        currency,
        width: isMobile ? 380 : 900,
        height: isMobile ? 210 : 280,
        showNetLine: true,
        caption: 'Income, spending and net by month'
      })
    }),

    el('div', { className: 'grid grid--split' }, [
      card({
        title: 'Where the money went',
        body: categories.rows.length
          ? rankedBars({ rows: categories.rows, currency })
          : emptyState({ iconName: 'chart', title: 'No spending recorded', text: 'Nothing to rank for this period.' })
      }),
      card({
        title: 'Savings rate over time',
        body: lineChart({
          points: savingsRateSeries(series).map((point, index) => ({
            ...point,
            longLabel: series[index].longLabel
          })),
          width: isMobile ? 380 : 460,
          height: 200,
          formatValue: (value) => formatPercent(value, 0),
          caption: 'Savings rate by month',
          fillArea: true
        })
      })
    ]),

    card({
      title: 'Month by month',
      body: [
        mom
          ? notice(
              `Compared with ${mom.from.longLabel}, income in ${mom.to.longLabel} changed by `
              + `${formatMoney(mom.income.absolute, currency, { signed: true })} and spending by `
              + `${formatMoney(mom.expenses.absolute, currency, { signed: true })}.`,
              { variant: 'info', iconName: 'info', title: 'Latest change' }
            )
          : null,
        el('div', { className: 'table-wrap mt-4' }, [
          el('table', { className: 'table trend-table' }, [
            el('caption', { className: 'sr-only', text: 'Income, spending, net and savings rate by month' }),
            el('thead', {}, [
              el('tr', {}, [
                el('th', { attrs: { scope: 'col' }, text: 'Month' }),
                el('th', { className: 'col-amount', attrs: { scope: 'col' }, text: t('Income') }),
                el('th', { className: 'col-amount', attrs: { scope: 'col' }, text: 'Spending' }),
                el('th', { className: 'col-amount', attrs: { scope: 'col' }, text: 'Net' }),
                el('th', { className: 'col-amount', attrs: { scope: 'col' }, text: 'Savings rate' })
              ])
            ]),
            el('tbody', {}, [...series].reverse().map((point) => el('tr', {}, [
              el('th', { attrs: { scope: 'row' }, text: point.longLabel }),
              el('td', { className: 'col-amount num', text: formatMoney(point.income, currency) }),
              el('td', { className: 'col-amount num', text: formatMoney(point.expenses, currency) }),
              el('td', {
                className: `col-amount num ${point.net < 0 ? 'text-neg' : ''}`.trim(),
                text: formatMoney(point.net, currency, { signed: true })
              }),
              el('td', { className: 'col-amount num', text: formatPercent(point.savingsRate, 1) })
            ])))
          ])
        ]),
        el('p', {
          className: 'summary-text mt-4',
          text: describeSeries(series, formatMoney, currency)
        }),
        mom
          ? el('p', { className: 'summary-text' }, [
              el('span', { text: 'Latest month versus the one before — income ' }),
              deltaCell(mom.income, currency),
              el('span', { text: ', spending ' }),
              deltaCell(mom.expenses, currency, { invert: true }),
              el('span', { text: '.' })
            ])
          : null
      ]
    })
  ]);
}
