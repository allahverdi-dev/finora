/**
 * Budgets.
 *
 * Budget state is communicated three ways at once — a labelled chip, the
 * percentage in text, and colour — so the "over budget" signal survives
 * greyscale printing, colour blindness and a screen reader.
 */

import { commit } from '../store.js';
import { el, icon, card, button, iconButton, emptyState, progressBar, toast, confirmDialog, notice } from '../ui.js';
import { evaluateMonth, monthSummary, deleteBudget, restoreBudget, copyBudgets, budgetsForMonth, rolloverBudgets } from '../budgets.js';
import { openBudgetForm } from '../forms.js';
import { buildHash } from '../router.js';
import {
  formatMoney,
  formatPercent,
  monthLabel,
  addMonths,
  daysBetween,
  monthRange,
  todayISO,
  safeDivide
} from '../utils.js';

function periodSelector(state, refresh) {
  const key = state.ui.currentMonth;

  const go = (delta) => {
    commit((current) => ({
      ...current,
      ui: { ...current.ui, currentMonth: addMonths(current.ui.currentMonth, delta) }
    }));
    refresh();
  };

  return el('div', { className: 'period-bar' }, [
    iconButton('left', 'Previous month', () => go(-1)),
    el('span', { className: 'period-bar__label', text: monthLabel(key), attrs: { 'aria-live': 'polite' } }),
    iconButton('right', 'Next month', () => go(1))
  ]);
}

/** "12 days left in October", or a note that the month is done. */
function monthProgressNote(state, key) {
  const { start, end } = monthRange(key, state.preferences.monthStartDay);
  const today = todayISO();

  if (today < start) return `${monthLabel(key, { long: true })} has not started yet.`;
  if (today > end) return `${monthLabel(key, { long: true })} is complete.`;

  const remaining = daysBetween(today, end);
  const total = daysBetween(start, end) + 1;
  const elapsed = total - remaining;
  return `${remaining} ${remaining === 1 ? 'day' : 'days'} left — ${Math.round(safeDivide(elapsed, total, 0) * 100)}% through the month.`;
}

function budgetCard(row, state, refresh) {
  const currency = state.preferences.currency;
  const { category } = row;

  const chipVariant = row.state === 'over' ? 'over' : row.state === 'warn' ? 'warn' : 'ok';

  return el('article', { className: `budget-card budget-card--${row.state}` }, [
    el('div', { className: 'budget-card__head' }, [
      el('span', {
        className: 'cat-icon',
        style: { '--swatch': `var(--cat-${category.color})` },
        attrs: { 'aria-hidden': 'true' }
      }, [icon(category.icon, { size: 16 })]),
      el('div', { className: 'budget-card__titles' }, [
        el('h3', { className: 'budget-card__name', text: category.name }),
        el('span', { className: `chip chip--${chipVariant}` }, [
          el('span', { className: 'chip__dot' }),
          el('span', { text: row.stateLabel })
        ])
      ]),
      el('div', { className: 'budget-card__actions' }, [
        iconButton('edit', `Edit ${category.name} budget`, () => {
          openBudgetForm({ budget: row.budget, onSaved: refresh });
        }),
        iconButton('trash', `Delete ${category.name} budget`, async () => {
          const confirmed = await confirmDialog({
            title: 'Delete budget?',
            message: `The ${category.name} budget for ${monthLabel(row.budget.month, { long: true })} will be removed. Transactions are not affected.`,
            confirmLabel: 'Delete',
            danger: true
          });
          if (!confirmed) return;

          const removed = deleteBudget(row.budget.id);
          refresh();
          toast('Budget deleted.', {
            action: { label: 'Undo', onClick: () => { restoreBudget(removed); refresh(); } }
          });
        }, { danger: true })
      ])
    ]),

    el('div', { className: 'budget-card__figures' }, [
      el('span', {}, [
        el('span', { className: 'budget-card__spent', text: formatMoney(row.spent, currency) }),
        el('span', { className: 'budget-card__limit', text: ` / ${formatMoney(row.allocated, currency)}` })
      ]),
      el('span', { className: 'budget-card__pct', text: `${row.percentUsed}%` })
    ]),

    progressBar(row.ratio, row.state, {
      label: `${category.name}: ${formatMoney(row.spent, currency)} of ${formatMoney(row.allocated, currency)} used, ${row.percentUsed} percent. ${row.stateLabel}.`
    }),

    el('div', { className: 'budget-card__foot' }, [
      el('span', {
        className: `budget-card__remaining ${row.remaining < 0 ? 'text-neg' : 'text-2'}`,
        text: row.remaining >= 0
          ? `${formatMoney(row.remaining, currency)} left`
          : `${formatMoney(Math.abs(row.remaining), currency)} over`
      }),
      el('a', {
        className: 'link',
        href: buildHash('/transactions', { cat: category.id, type: 'expense' }),
        text: 'View spending'
      })
    ])
  ]);
}

export function render({ state, refresh }) {
  const key = state.ui.currentMonth;
  const currency = state.preferences.currency;
  const rows = evaluateMonth(state, key);
  const summary = monthSummary(state, key);
  const previousMonth = addMonths(key, -1);
  const previousCount = budgetsForMonth(state, previousMonth).length;

  const header = el('header', { className: 'page-head' }, [
    el('div', { className: 'page-head__text' }, [
      el('p', { className: 'page-head__eyebrow', text: 'Planning' }),
      el('h1', { className: 'page-head__title', text: `${monthLabel(key, { long: true })} budget` }),
      el('p', { className: 'page-head__sub', text: monthProgressNote(state, key) })
    ]),
    el('div', { className: 'page-head__actions' }, [
      periodSelector(state, refresh),
      previousCount ? button('Roll over unused funds', { variant:'secondary', onClick:async()=>{
        if(!await confirmDialog({title:'Roll over unused funds?',message:'For categories without a budget this month, copy the previous limit plus any positive unused amount. Existing budgets are not changed.',confirmLabel:'Roll over'}))return;
        const count=rolloverBudgets(previousMonth,key);refresh();toast(`Created ${count} budgets with rollover.`);
      }}) : null,
      button('New budget', {
        variant: 'primary',
        iconName: 'plus',
        onClick: () => openBudgetForm({ month: key, onSaved: refresh })
      })
    ])
  ]);

  if (!rows.length) {
    return el('div', { className: 'stack' }, [
      header,
      card({
        body: emptyState({
          iconName: 'wallet',
          title: `No budgets for ${monthLabel(key, { long: true })}`,
          text: 'Set a monthly limit on the categories you want to keep an eye on. '
            + 'Spending is counted automatically from your transactions.',
          action: el('div', { className: 'inline' }, [
            button('Create a budget', {
              variant: 'primary',
              iconName: 'plus',
              onClick: () => openBudgetForm({ month: key, onSaved: refresh })
            }),
            previousCount
              ? button(`Copy ${previousCount} from ${monthLabel(previousMonth)}`, {
                  variant: 'secondary',
                  onClick: () => {
                    const created = copyBudgets(previousMonth, key);
                    refresh();
                    toast(`Copied ${created} ${created === 1 ? 'budget' : 'budgets'}.`);
                  }
                })
              : null
          ])
        })
      })
    ]);
  }

  const overallState = summary.ratio > 1 ? 'over' : summary.ratio >= 0.8 ? 'warn' : 'normal';

  return el('div', { className: 'stack' }, [
    header,

    el('div', { className: 'grid grid--kpi' }, [
      el('article', { className: 'stat' }, [
        el('p', { className: 'stat__label', text: 'Planned' }),
        el('p', { className: 'stat__value num', text: formatMoney(summary.allocated, currency) })
      ]),
      el('article', { className: 'stat' }, [
        el('p', { className: 'stat__label', text: 'Spent' }),
        el('p', { className: 'stat__value num', text: formatMoney(summary.spent, currency) })
      ]),
      el('article', { className: 'stat' }, [
        el('p', { className: 'stat__label', text: 'Remaining' }),
        el('p', {
          className: `stat__value num ${summary.remaining < 0 ? 'text-neg' : ''}`.trim(),
          text: formatMoney(summary.remaining, currency)
        })
      ]),
      el('article', { className: 'stat' }, [
        el('p', { className: 'stat__label', text: 'Categories' }),
        el('p', { className: 'stat__value num', text: String(summary.count) }),
        el('p', { className: 'stat__note' }, [
          summary.overCount
            ? el('span', { className: 'chip chip--over' }, [el('span', { className: 'chip__dot' }), el('span', { text: `${summary.overCount} over` })])
            : null,
          summary.warnCount
            ? el('span', { className: 'chip chip--warn' }, [el('span', { className: 'chip__dot' }), el('span', { text: `${summary.warnCount} near limit` })])
            : null,
          !summary.overCount && !summary.warnCount
            ? el('span', { className: 'chip chip--ok' }, [el('span', { className: 'chip__dot' }), el('span', { text: 'All on track' })])
            : null
        ])
      ])
    ]),

    summary.overCount
      ? notice(
          `${summary.overCount} ${summary.overCount === 1 ? 'category has' : 'categories have'} gone past the limit set for `
          + `${monthLabel(key, { long: true })}.`,
          { variant: 'warn', iconName: 'alert', title: 'Over budget' }
        )
      : null,

    el('section', { className: 'budget-overall' }, [
      el('div', { className: 'budget-overall__head' }, [
        el('h2', { className: 'card__title', text: 'Overall progress' }),
        el('span', { className: 'budget-overall__pct', text: `${Math.round(summary.ratio * 100)}% used` })
      ]),
      progressBar(summary.ratio, overallState, {
        label: `Overall: ${formatMoney(summary.spent, currency)} of ${formatMoney(summary.allocated, currency)} used, `
          + `${formatPercent(summary.ratio, 0)}.`
      }),
      el('div', { className: 'budget-overall__legend' }, [
        el('span', {}, [document.createTextNode('Planned '), el('strong', { text: formatMoney(summary.allocated, currency) })]),
        el('span', {}, [document.createTextNode('Spent '), el('strong', { text: formatMoney(summary.spent, currency) })]),
        el('span', {}, [document.createTextNode('Remaining '), el('strong', { text: formatMoney(summary.remaining, currency) })])
      ])
    ]),

    el('div', { className: 'grid grid--cards' }, rows.map((row) => budgetCard(row, state, refresh))),

    previousCount && rows.length < previousCount
      ? el('div', {}, [
          button(`Copy remaining budgets from ${monthLabel(previousMonth)}`, {
            variant: 'secondary',
            onClick: () => {
              const created = copyBudgets(previousMonth, key);
              refresh();
              toast(created ? `Copied ${created} ${created === 1 ? 'budget' : 'budgets'}.` : 'Nothing left to copy.');
            }
          })
        ])
      : null
  ]);
}
