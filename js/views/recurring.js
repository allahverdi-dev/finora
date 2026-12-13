/**
 * Recurring payments: bills, subscriptions and recurring income.
 *
 * The monthly-equivalent figure is the point of this screen — it is the only
 * way to compare a weekly transit pass with a yearly subscription honestly.
 */

import { el, icon, card, button, iconButton, emptyState, toast, confirmDialog, notice } from '../ui.js';
import {
  partitionItems,
  monthlyEquivalent,
  effectiveNextDate,
  monthlyTotals,
  upcomingPayments, overduePayments,
  frequencyLabel,
  setActive,
  deleteRecurring,
  restoreRecurring,
  markOccurrencePaid
} from '../recurring.js';
import { getCategory } from '../categories.js';
import { openRecurringForm } from '../forms.js';
import { formatMoney, formatDate, relativeDayLabel } from '../utils.js';
import { UPCOMING_WINDOW_DAYS } from '../config.js';

/* ============================================================
   Rows
   ============================================================ */

function recurringRow(state, item, refresh) {
  const category = getCategory(state, item.categoryId);
  const perMonth = monthlyEquivalent(item.amount, item.frequency, item.interval);
  const next = effectiveNextDate(item);
  const showEquivalent = item.frequency !== 'monthly'||(item.interval||1)>1;

  const toggle = el('button', {
    type: 'button',
    className: 'toggle',
    attrs: {
      role: 'switch',
      'aria-checked': String(item.active),
      'aria-label': `${item.title} is ${item.active ? 'active' : 'paused'}. ${item.active ? 'Pause' : 'Resume'} it.`
    },
    on: {
      click: () => {
        setActive(item.id, !item.active);
        refresh();
        toast(item.active ? `${item.title} paused.` : `${item.title} resumed.`);
      }
    }
  });
  toggle.setAttribute('aria-pressed', String(item.active));

  return el('div', { className: `rec-row${item.active ? '' : ' rec-row--paused'}` }, [
    el('span', {
      className: 'cat-icon',
      style: { '--swatch': `var(--cat-${category.color})` },
      attrs: { 'aria-hidden': 'true' }
    }, [icon(category.icon, { size: 16 })]),

    el('span', { className: 'rec-row__main' }, [
      el('span', { className: 'rec-row__title', text: item.title }),
      el('span', { className: 'rec-row__meta' }, [
        el('span', { text: category.name }),
        el('span', { className: 'dot', text: '·' }),
        el('span', { text: frequencyLabel(item.frequency,item.interval) }),
        el('span', { className: 'dot', text: '·' }),
        el('span', {
          text: item.active ? (next ? `Next ${formatDate(next, { withYear: true })}` : 'Ended') : 'Paused'
        })
      ])
    ]),

    el('span', { className: 'rec-row__end' }, [
      el('span', { className: 'rec-row__figures' }, [
        el('span', {
          className: `rec-row__amount ${item.type === 'income' ? 'amount--in' : ''}`.trim(),
          text: formatMoney(item.amount, item.currency)
        }),
        showEquivalent
          ? el('span', { className: 'rec-row__equiv', text: `${formatMoney(perMonth, item.currency)}/mo` })
          : null
      ]),
      toggle,
      el('span', { className: 'rec-row__actions' }, [
        iconButton('edit', `Edit ${item.title}`, () => openRecurringForm({ item, onSaved: refresh })),
        iconButton('trash', `Delete ${item.title}`, async () => {
          const confirmed = await confirmDialog({
            title: 'Delete recurring item?',
            message: `"${item.title}" will stop appearing in upcoming payments. Transactions already recorded from it are kept.`,
            confirmLabel: 'Delete',
            danger: true
          });
          if (!confirmed) return;

          const removed = deleteRecurring(item.id);
          refresh();
          toast('Recurring item deleted.', {
            action: { label: 'Undo', onClick: () => { restoreRecurring(removed); refresh(); } }
          });
        }, { danger: true })
      ])
    ])
  ]);
}

function sectionCard(title, items, state, refresh, { emptyText }) {
  if (!items.length) {
    return card({
      title,
      body: emptyState({ iconName: 'repeat', title: `No ${title.toLowerCase()} yet`, text: emptyText })
    });
  }
  return card({
    title,
    body: el('div', {}, items.map((item) => recurringRow(state, item, refresh))),
    flush: true
  });
}

/* ============================================================
   Upcoming
   ============================================================ */

function upcomingCard(state, refresh, overdue=false) {
  const rows = overdue ? overduePayments(state) : upcomingPayments(state);
  const title=overdue?'Unrecorded payments · last 90 days':`Next ${UPCOMING_WINDOW_DAYS} days`;

  if (!rows.length) {
    return card({
      title,
      body: emptyState({
        iconName: 'calendar',
        title: overdue?'No unrecorded payments':'Nothing scheduled',
        text: overdue?'No unrecorded active schedule occurrences in the last 90 days.':'Active recurring items due in the next month will be listed here.'
      })
    });
  }

  const list = el('div', { className: 'upnext' }, rows.map((row) => el('div', { className: 'upnext__item' }, [
    el('span', { className: 'upnext__main' }, [
      el('span', { className: 'upnext__title', text: row.item.title }),
      el('span', { className: 'upnext__when' }, [
        el('span', { text: `${formatDate(row.date, { withYear: true })} · ${relativeDayLabel(row.date)}` })
      ])
    ]),
    el('span', {
      className: `upnext__amount ${row.item.type === 'income' ? 'amount--in' : ''}`.trim(),
      text: formatMoney(row.item.amount, row.item.currency)
    }),
    row.paid
      ? el('span', { className: 'chip chip--ok' }, [icon('check', { size: 11 }), el('span', { text: 'Recorded' })])
      : el('span', { className: 'upnext__pay' }, [
          button(row.item.type === 'income' ? 'Received' : 'Paid', {
            variant: 'secondary',
            small: true,
            attrs: { 'aria-label': `Mark ${row.item.title} on ${formatDate(row.date, { withYear: true })} as ${row.item.type === 'income' ? 'received' : 'paid'}` },
            onClick: () => {
              const result = markOccurrencePaid(row.item.id, row.date);
              if (result.duplicate) {
                toast('That payment is already recorded.', { variant: 'error' });
                return;
              }
              if (!result.ok) {
                toast('That payment could not be recorded.', { variant: 'error' });
                return;
              }
              refresh();
              toast(`${row.item.title} recorded as a transaction.`);
            }
          })
        ])
  ])));

  return card({ title, body: list, flush: true });
}

/* ============================================================
   View
   ============================================================ */

export function render({ state, refresh }) {
  const currency = state.preferences.currency;
  const { bills, subscriptions, income } = partitionItems(state);
  const totals = monthlyTotals(state);
  const hasAny = state.recurringItems.length > 0;

  const header = el('header', { className: 'page-head' }, [
    el('div', { className: 'page-head__text' }, [
      el('p', { className: 'page-head__eyebrow', text: 'Commitments' }),
      el('h1', { className: 'page-head__title', text: 'Recurring' }),
      el('p', {
        className: 'page-head__sub',
        text: 'Bills, subscriptions and regular income, normalised to a monthly figure so they can be compared.'
      })
    ]),
    el('div', { className: 'page-head__actions' }, [
      button('New recurring item', {
        variant: 'primary',
        iconName: 'plus',
        onClick: () => openRecurringForm({ onSaved: refresh })
      })
    ])
  ]);

  if (!hasAny) {
    return el('div', { className: 'stack' }, [
      header,
      card({
        body: emptyState({
          iconName: 'repeat',
          title: 'No recurring items yet',
          text: 'Add the things that come out every month — rent, broadband, subscriptions — '
            + 'and Finora will show what they cost you and when they are next due.',
          action: button('Add a recurring item', {
            variant: 'primary',
            iconName: 'plus',
            onClick: () => openRecurringForm({ onSaved: refresh })
          })
        })
      })
    ]);
  }

  const summaryPanel = card({
    title: 'Monthly cost',
    body: [
      el('div', { className: 'rec-total' }, [
        el('p', { className: 'rec-total__value', text: formatMoney(totals.expense, currency) }),
        el('p', { className: 'text-xs text-3', text: `${formatMoney(totals.expense * 12, currency)} a year at this rate.` }),
        el('div', { className: 'rec-total__split' }, [
          el('div', {}, [
            el('span', { text: 'Recurring income' }),
            el('strong', { className: 'text-pos', text: formatMoney(totals.income, currency) })
          ]),
          el('div', {}, [
            el('span', { text: 'Net per month' }),
            el('strong', { text: formatMoney(totals.net, currency, { signed: true }) })
          ]),
          el('div', {}, [
            el('span', { text: 'Subscriptions only' }),
            el('strong', {
              text: formatMoney(
                subscriptions
                  .filter((item) => item.active && item.currency === currency)
                  .reduce((total, item) => total + monthlyEquivalent(item.amount, item.frequency, item.interval), 0),
                currency
              )
            })
          ])
        ])
      ])
    ],
    flush: true
  });

  return el('div', { className: 'stack' }, [
    header,

    totals.excluded
      ? notice(
          `${totals.excluded} recurring ${totals.excluded === 1 ? 'item is' : 'items are'} in another currency and `
          + 'are not included in the monthly totals.',
          { variant: 'warn', iconName: 'alert' }
        )
      : null,

    el('div', { className: 'grid grid--split' }, [
      el('div', { className: 'stack' }, [
        sectionCard('Bills', bills, state, refresh, {
          emptyText: 'Rent, utilities and other regular expenses go here.'
        }),
        sectionCard('Subscriptions', subscriptions, state, refresh, {
          emptyText: 'Anything in the Subscriptions category is grouped here.'
        }),
        sectionCard('Recurring income', income, state, refresh, {
          emptyText: 'Salary and other regular income go here.'
        })
      ]),
      el('div', { className: 'stack' }, [
        summaryPanel,
        upcomingCard(state, refresh),
        upcomingCard(state, refresh,true)
      ])
    ])
  ]);
}
