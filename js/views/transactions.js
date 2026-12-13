import { t } from '../i18n.js';
/**
 * Transactions ledger.
 *
 * Filters, sorting and paging live in the URL query string, so any view of the
 * ledger can be bookmarked, shared or reached with the back button.
 *
 * The desktop layout is a real `<table>` — it is tabular data, and the semantics
 * give screen-reader users row and column context for free. Below 720px the same
 * data is rendered as a day-grouped list instead, because a seven-column table
 * on a phone is either unreadable or requires horizontal scrolling.
 */

import { el, icon, card, button, iconButton, emptyState, toast, confirmDialog, announce } from '../ui.js';
import {
  filterTransactions,
  sortTransactions,
  totalsFor,
  groupByDate,
  deleteTransaction, isDebtInterest,
  restoreTransaction,
  EMPTY_FILTERS
} from '../transactions.js';
import { getCategory, categoriesOfKind } from '../categories.js';
import { getAccount } from '../accounts.js';
import { openTransactionForm, openTransactionDetails } from '../forms.js';
import { transactionsToCSV, downloadFile, exportFilename } from '../import-export.js';
import { openDialog } from '../ui.js';
import {
  formatMoney,
  formatDate,
  formatFullDate,
  debounce,
  isValidISODate
} from '../utils.js';

const PAGE_SIZE = 40;

/* ============================================================
   Query <-> filter state
   ============================================================ */

function readQuery(query) {
  return {
    filters: {
      ...EMPTY_FILTERS,
      query: query.q || '',
      from: isValidISODate(query.from) ? query.from : '',
      to: isValidISODate(query.to) ? query.to : '',
      categoryId: query.cat || '',
      accountId: query.acc || '',
      type: ['income', 'expense'].includes(query.type) ? query.type : 'all',
      recurring: ['recurring', 'oneoff'].includes(query.rec) ? query.rec : 'all'
    },
    sort: ['date', 'amount', 'title', 'category'].includes(query.sort) ? query.sort : 'date',
    direction: query.dir === 'asc' ? 'asc' : 'desc',
    page: Math.max(1, Number.parseInt(query.page, 10) || 1)
  };
}

function toQuery({ filters, sort, direction, page }) {
  return {
    q: filters.query || '',
    from: filters.from || '',
    to: filters.to || '',
    cat: filters.categoryId || '',
    acc: filters.accountId || '',
    type: filters.type === 'all' ? '' : filters.type,
    rec: filters.recurring === 'all' ? '' : filters.recurring,
    sort: sort === 'date' ? '' : sort,
    dir: direction === 'desc' ? '' : direction,
    page: page > 1 ? String(page) : ''
  };
}

function activeFilterCount(filters) {
  let count = 0;
  if (filters.from || filters.to) count += 1;
  if (filters.categoryId) count += 1;
  if (filters.accountId) count += 1;
  if (filters.type !== 'all') count += 1;
  if (filters.recurring !== 'all') count += 1;
  return count;
}

/* ============================================================
   Row actions
   ============================================================ */

function rowActions(state, tx, refresh) {
  if(isDebtInterest(state,tx.id))return el('span',{className:'text-xs',text:'Linked debt payment'});
  return el('span', { className: 'tx-actions' }, [
    iconButton('edit', `Edit ${tx.title}`, () => {
      openTransactionForm({ transaction: tx, onSaved: refresh });
    }),
    iconButton('trash', `Delete ${tx.title}`, async () => {
      const confirmed = await confirmDialog({
        title: 'Delete transaction?',
        message: `"${tx.title}" for ${formatMoney(tx.amount, tx.currency)} on ${formatFullDate(tx.date)} will be removed.`,
        confirmLabel: 'Delete',
        danger: true
      });
      if (!confirmed) return;

      const removed = deleteTransaction(tx.id);
      refresh();
      // Confirmation *and* undo: deleting money records deserves both.
      toast('Transaction deleted.', {
        action: {
          label: 'Undo',
          onClick: () => {
            restoreTransaction(removed);
            refresh();
            announce('Transaction restored.');
          }
        }
      });
    }, { danger: true })
  ]);
}

/* ============================================================
   Desktop table
   ============================================================ */

function sortableHeader(label, key, current, direction, onSort, { alignRight = false } = {}) {
  const isActive = current === key;
  const sortValue = isActive ? (direction === 'asc' ? 'ascending' : 'descending') : 'none';

  return el('th', {
    attrs: { scope: 'col', 'aria-sort': sortValue },
    className: alignRight ? 'col-amount' : ''
  }, [
    el('button', {
      type: 'button',
      className: 'th-sort',
      attrs: { 'aria-label': `Sort by ${label}` },
      on: { click: () => onSort(key) }
    }, [
      el('span', { text: label }),
      icon('arrowUp', { size: 12, className: 'th-sort__arrow' })
    ])
  ]);
}

function buildTable(state, rows, { sort, direction }, onSort, refresh) {
  const head = el('thead', {}, [
    el('tr', {}, [
      sortableHeader('Description', 'title', sort, direction, onSort),
      sortableHeader('Category', 'category', sort, direction, onSort),
      el('th', { attrs: { scope: 'col' }, text: t('Account') }),
      sortableHeader('Date', 'date', sort, direction, onSort),
      sortableHeader('Amount', 'amount', sort, direction, onSort, { alignRight: true }),
      el('th', { className: 'col-actions', attrs: { scope: 'col' } }, [
        el('span', { className: 'sr-only', text: 'Actions' })
      ])
    ])
  ]);

  const body = el('tbody', {}, rows.map((tx) => {
    const category = getCategory(state, tx.categoryId);
    const account = getAccount(state, tx.accountId);

    return el('tr', {}, [
      el('td', {}, [
        el('span', { className: 'tx-title-cell' }, [
          el('span', {
            className: 'cat-icon',
            style: { '--swatch': `var(--cat-${category.color})` },
            attrs: { 'aria-hidden': 'true' }
          }, [icon(category.icon, { size: 16 })]),
          el('span', { className: 'tx-title-cell__text' }, [
            el('span', { className: 'tx-title-cell__name', text: tx.title, attrs: { title: tx.title } }),
            tx.notes ? el('span', { className: 'tx-title-cell__note', text: tx.notes }) : null,
            tx.recurringId
              ? el('span', { className: 'chip chip--muted' }, [icon('repeat', { size: 10 }), el('span', { text: t('Recurring') })])
              : null
          ])
        ])
      ]),
      el('td', {}, [
        el('span', { className: 'tx-cat' }, [
          el('span', { className: 'swatch', style: { '--swatch': `var(--cat-${category.color})` } }),
          el('span', { text: category.name })
        ])
      ]),
      el('td', { className: 'text-2', text: account.name }),
      el('td', { className: 'text-2 num', text: formatDate(tx.date, { withYear: true }) }),
      el('td', { className: 'col-amount' }, [
        el('span', {
          className: `amount ${tx.type === 'income' ? 'amount--in' : ''}`.trim(),
          text: formatMoney(tx.type === 'income' ? tx.amount : -tx.amount, tx.currency, { signed: true })
        })
      ]),
      el('td', { className: 'col-actions' }, [rowActions(state, tx, refresh)])
    ]);
  }));

  return el('div', { className: 'table-wrap' }, [
    el('table', { className: 'table' }, [
      el('caption', { className: 'sr-only', text: 'Transactions, sortable by column' }),
      head,
      body
    ])
  ]);
}

/* ============================================================
   Mobile list
   ============================================================ */

function buildMobileList(state, rows, refresh) {
  const groups = groupByDate(rows);

  return el('div', {}, groups.flatMap((group) => {
    const dayTotal = group.items.reduce(
      (total, tx) => total + (tx.type === 'income' ? tx.amount : -tx.amount),
      0
    );

    return [
      el('div', { className: 'tx-daygroup' }, [
        el('span', { text: formatDate(group.date, { withYear: true }) }),
        el('span', { text: formatMoney(dayTotal, state.preferences.currency, { signed: true }) })
      ]),
      ...group.items.map((tx) => {
        const category = getCategory(state, tx.categoryId);
        return el('button', {
          type: 'button',
          className: 'row',
          attrs: { 'aria-label': `${tx.title}, ${formatMoney(tx.amount, tx.currency)}, ${category.name}. Open details.` },
          on: {
            click: () => openTransactionDetails(tx, {
              onEdit: isDebtInterest(state,tx.id)?null:() => openTransactionForm({ transaction: tx, onSaved: refresh })
            })
          }
        }, [
          el('span', {
            className: 'cat-icon',
            style: { '--swatch': `var(--cat-${category.color})` },
            attrs: { 'aria-hidden': 'true' }
          }, [icon(category.icon, { size: 16 })]),
          el('span', { className: 'row__main' }, [
            el('span', { className: 'row__title', text: tx.title }),
            el('span', { className: 'row__meta' }, [
              el('span', { text: category.name }),
              tx.recurringId ? el('span', { className: 'dot', text: '·' }) : null,
              tx.recurringId ? el('span', { text: t('Recurring') }) : null
            ])
          ]),
          el('span', { className: 'row__end' }, [
            el('span', {
              className: `row__amount ${tx.type === 'income' ? 'amount--in' : ''}`.trim(),
              text: formatMoney(tx.type === 'income' ? tx.amount : -tx.amount, tx.currency, { signed: true })
            })
          ])
        ]);
      })
    ];
  }));
}

/* ============================================================
   Filters
   ============================================================ */

function buildFilterControls(state, filters, update) {
  const categories = [
    { value: '', label: 'All categories' },
    ...categoriesOfKind(state).map((category) => ({ value: category.id, label: category.name }))
  ];
  const accounts = [
    { value: '', label: 'All accounts' },
    ...state.accounts.map((account) => ({ value: account.id, label: account.name }))
  ];

  const make = (options, value, key, label) => {
    const node = el('select', { className: 'select', attrs: { 'aria-label': label } });
    for (const option of options) {
      node.appendChild(el('option', { value: option.value, text: option.label }));
    }
    node.value = value;
    node.addEventListener('change', () => update({ [key]: node.value }));
    return node;
  };

  const fromInput = el('input', {
    type: 'date', className: 'input', value: filters.from,
    attrs: { 'aria-label': 'From date' },
    on: { change: (event) => update({ from: event.target.value }) }
  });
  const toInput = el('input', {
    type: 'date', className: 'input', value: filters.to,
    attrs: { 'aria-label': 'To date' },
    on: { change: (event) => update({ to: event.target.value }) }
  });

  return {
    type: make([
      { value: 'all', label: 'Income and expenses' },
      { value: 'income', label: 'Income only' },
      { value: 'expense', label: 'Expenses only' }
    ], filters.type, 'type', 'Transaction type'),
    category: make(categories, filters.categoryId, 'categoryId', 'Category'),
    account: make(accounts, filters.accountId, 'accountId', 'Account'),
    recurring: make([
      { value: 'all', label: 'All entries' },
      { value: 'recurring', label: 'From recurring' },
      { value: 'oneoff', label: 'One-off only' }
    ], filters.recurring, 'recurring', 'Recurring status'),
    from: fromInput,
    to: toInput
  };
}

/* ============================================================
   View
   ============================================================ */

export function render({ state, router, refresh, isMobile }) {
  const query = router.current().query;
  const { filters, sort, direction, page } = readQuery(query);
  const currency = state.preferences.currency;

  /** Writes new settings into the URL and re-renders. */
  function update(patch, { resetPage = true } = {}) {
    const next = {
      filters: { ...filters, ...patch },
      sort: patch.sort !== undefined ? patch.sort : sort,
      direction: patch.direction !== undefined ? patch.direction : direction,
      page: resetPage ? 1 : (patch.page || page)
    };
    router.setQuery(toQuery(next));
    refresh();
  }

  function onSort(key) {
    const nextDirection = sort === key && direction === 'desc' ? 'asc' : 'desc';
    update({ sort: key, direction: nextDirection });
  }

  const matched = filterTransactions(state, filters);
  const sorted = sortTransactions(state, matched, sort, direction);
  const totals = totalsFor(matched, currency);

  const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pageRows = sorted.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const controls = buildFilterControls(state, filters, update);
  const filterCount = activeFilterCount(filters);

  /* ---- search ---- */
  const searchInput = el('input', {
    type: 'search',
    className: 'input',
    value: filters.query,
    placeholder: 'Search description, notes or category',
    attrs: { 'aria-label': 'Search transactions', autocomplete: 'off', spellcheck: 'false' }
  });

  const runSearch = debounce((value) => update({ query: value }), 220);
  searchInput.addEventListener('input', (event) => runSearch(event.target.value));

  /* ---- filter sheet for small screens ---- */
  function openFilterSheet() {
    const sheetControls = buildFilterControls(state, filters, (patch) => {
      dialog.close();
      update(patch);
    });

    const dialog = openDialog({
      title: 'Filter transactions',
      body: el('div', { className: 'stack' }, [
        el('label', { className: 'field__label', text: t('Type') }), sheetControls.type,
        el('label', { className: 'field__label', text: t('Category') }), sheetControls.category,
        el('label', { className: 'field__label', text: t('Account') }), sheetControls.account,
        el('label', { className: 'field__label', text: 'Source' }), sheetControls.recurring,
        el('label', { className: 'field__label', text: 'From' }), sheetControls.from,
        el('label', { className: 'field__label', text: 'To' }), sheetControls.to
      ]),
      footer: [
        button('Clear all', {
          variant: 'ghost',
          onClick: () => { dialog.close(); update({ ...EMPTY_FILTERS, query: filters.query }); }
        }),
        button('Done', { variant: 'primary', onClick: () => dialog.close() })
      ]
    });
  }

  /* ---- body ---- */
  let listBody;
  if (!state.transactions.length) {
    listBody = emptyState({
      iconName: 'ledger',
      title: 'No transactions yet',
      text: 'Record what comes in and what goes out. Everything else in Finora is built from this.',
      action: button('Add your first transaction', {
        variant: 'primary',
        iconName: 'plus',
        onClick: () => openTransactionForm({ onSaved: refresh })
      })
    });
  } else if (!sorted.length) {
    listBody = emptyState({
      iconName: 'search',
      title: 'Nothing matches',
      text: filters.query
        ? `No transaction matches "${filters.query}" with the current filters.`
        : 'No transaction matches the current filters.',
      action: button('Clear filters', {
        variant: 'secondary',
        onClick: () => update({ ...EMPTY_FILTERS })
      })
    });
  } else {
    listBody = isMobile
      ? buildMobileList(state, pageRows, refresh)
      : buildTable(state, pageRows, { sort, direction }, onSort, refresh);
  }

  const summaryLine = sorted.length
    ? el('div', { className: 'tx-summary' }, [
        el('span', {}, [document.createTextNode('Showing '), el('strong', { text: String(pageRows.length) }), document.createTextNode(` of ${sorted.length}`)]),
        el('span', {}, [document.createTextNode('In '), el('strong', { className: 'text-pos', text: formatMoney(totals.income, currency) })]),
        el('span', {}, [document.createTextNode('Out '), el('strong', { text: formatMoney(totals.expenses, currency) })]),
        el('span', {}, [document.createTextNode('Net '), el('strong', { text: formatMoney(totals.net, currency, { signed: true }) })]),
        totals.excludedCount
          ? el('span', { className: 'text-3', text: `${totals.excludedCount} in other currencies not counted` })
          : null
      ])
    : null;

  const pager = pageCount > 1
    ? el('div', { className: 'pager mt-4' }, [
        el('p', { className: 'pager__info', text: `Page ${safePage} of ${pageCount}` }),
        el('div', { className: 'inline' }, [
          button('Previous', {
            variant: 'secondary',
            small: true,
            onClick: () => update({ page: safePage - 1 }, { resetPage: false }),
            attrs: safePage <= 1 ? { disabled: true } : {}
          }),
          button('Next', {
            variant: 'secondary',
            small: true,
            onClick: () => update({ page: safePage + 1 }, { resetPage: false }),
            attrs: safePage >= pageCount ? { disabled: true } : {}
          })
        ])
      ])
    : null;

  return el('div', { className: 'stack' }, [
    el('header', { className: 'page-head' }, [
      el('div', { className: 'page-head__text' }, [
        el('p', { className: 'page-head__eyebrow', text: t('Ledger') }),
        el('h1', { className: 'page-head__title', text: t('Transactions') })
      ]),
      el('div', { className: 'page-head__actions' }, [
        button('Export CSV', {
          variant: 'secondary',
          iconName: 'download',
          onClick: () => {
            if (!sorted.length) {
              toast('There is nothing to export.', { variant: 'error' });
              return;
            }
            downloadFile(exportFilename('csv'), transactionsToCSV(state, sorted), 'text/csv');
            toast(`Exported ${sorted.length} transactions.`);
          }
        }),
        button('New transaction', {
          variant: 'primary',
          iconName: 'plus',
          onClick: () => openTransactionForm({ onSaved: refresh })
        })
      ])
    ]),

    el('div', { className: 'tx-toolbar' }, [
      el('div', { className: 'tx-search' }, [
        icon('search', { size: 17, className: 'tx-search__icon' }),
        searchInput
      ]),
      el('div', { className: 'tx-toolbar__row' }, [
        controls.type,
        controls.category,
        controls.account,
        controls.recurring,
        controls.from,
        controls.to,
        el('button', {
          type: 'button',
          className: 'btn btn--secondary tx-filters-btn',
          on: { click: openFilterSheet }
        }, [
          icon('filter', { size: 16 }),
          el('span', { text: filterCount ? `Filters (${filterCount})` : 'Filters' })
        ]),
        filterCount
          ? button('Clear', { variant: 'ghost', small: true, onClick: () => update({ ...EMPTY_FILTERS, query: filters.query }) })
          : null
      ])
    ]),

    card({ body: [listBody, summaryLine], flush: true }),
    pager
  ]);
}
