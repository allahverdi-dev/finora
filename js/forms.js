/**
 * Modal forms for creating and editing records.
 *
 * Each form validates through its domain module, so the same rules apply
 * whether a record arrives from the UI, an import or storage. Errors are shown
 * inline, tied to their input with `aria-describedby`, and focus moves to the
 * first problem so keyboard and screen-reader users are not left guessing.
 */

import { getState } from './store.js';
import { el, field, select, openDialog, button, toast, announce, clear } from './ui.js';
import { categoryOptions } from './categories.js';
import { accountOptions, defaultAccountId, getAccount } from './accounts.js';
import { validateTransaction, addTransaction, updateTransaction, isDebtInterest } from './transactions.js';
import { validateBudget, addBudget, updateBudget, availableCategories } from './budgets.js';
import { validateRecurring, addRecurring, updateRecurring } from './recurring.js';
import { validateGoal, addGoal, updateGoal, addContribution, evaluateGoal } from './goals.js';
import { CURRENCY_CODES, FREQUENCIES, FREQUENCY_LABELS } from './config.js';
import { todayISO, currentMonthKey, monthLabel, addMonths, formatMoney, isValidMonthKey } from './utils.js';

/* ============================================================
   Shared building blocks
   ============================================================ */

function textInput({ value = '', placeholder = '', maxLength = 120, type = 'text', inputMode = null, extraClass = '' } = {}) {
  return el('input', {
    type,
    className: `input ${extraClass}`.trim(),
    value,
    placeholder,
    attrs: {
      maxlength: String(maxLength),
      autocomplete: 'off',
      ...(inputMode ? { inputmode: inputMode } : {})
    }
  });
}

/**
 * Type switch used by both the transaction and recurring forms.
 * Two real radio inputs in a fieldset — keyboard-navigable by arrow keys and
 * announced as a group, which a pair of styled buttons would not be.
 */
function typeChooser(name, value, onChange) {
  const options = [
    { id: 'expense', label: 'Expense' },
    { id: 'income', label: 'Income' }
  ];

  const group = el('div', { className: 'segmented', attrs: { role: 'radiogroup', 'aria-label': 'Transaction type' } });

  options.forEach((option) => {
    const input = el('input', {
      type: 'radio',
      name,
      value: option.id,
      className: 'sr-only',
      id: `${name}-${option.id}`,
      checked: option.id === value,
      on: { change: () => onChange(option.id) }
    });
    const label = el('label', {
      className: 'segmented__opt',
      text: option.label,
      attrs: { for: `${name}-${option.id}` }
    });
    // Keep the pressed styling in step with the radio state.
    input.addEventListener('change', () => {
      for (const sibling of group.querySelectorAll('label')) {
        sibling.setAttribute('aria-pressed', String(sibling === label));
      }
    });
    label.setAttribute('aria-pressed', String(option.id === value));
    group.appendChild(input);
    group.appendChild(label);
  });

  return group;
}

/** Applies a validation result to a set of fields; returns true when clean. */
function applyErrors(controls, errors) {
  let firstBad = null;
  for (const [key, control] of Object.entries(controls)) {
    const message = errors[key] || '';
    control.setError(message);
    if (message && !firstBad) firstBad = control.input;
  }
  if (firstBad) {
    firstBad.focus();
    announce('The form has errors. Check the highlighted fields.');
  }
  return !firstBad;
}

function monthOptions(around = currentMonthKey(), back = 12, forward = 6) {
  const options = [];
  for (let offset = -back; offset <= forward; offset += 1) {
    const key = addMonths(around, offset);
    options.push({ value: key, label: monthLabel(key, { long: true }) });
  }
  return options;
}

/* ============================================================
   Transaction
   ============================================================ */

/**
 * @param {{transaction?: object, defaults?: object, onSaved?: Function}} [options]
 */
export function openTransactionForm({ transaction = null, defaults = {}, onSaved = null } = {}) {
  const state = getState();
  if(transaction&&isDebtInterest(state,transaction.id)){toast('Edit or reverse this payment from Debts.',{variant:'error'});return null;}
  const editing = Boolean(transaction);

  let type = transaction ? transaction.type : (defaults.type || 'expense');

  const titleControl = field({
    id: 'tx-title',
    label: 'Description',
    input: textInput({
      value: transaction ? transaction.title : '',
      placeholder: 'Weekly food shop'
    })
  });

  const amountControl = field({
    id: 'tx-amount',
    label: 'Amount',
    hint: 'Enter a positive number. Income or expense is set above.',
    input: textInput({
      value: transaction ? String(transaction.amount) : '',
      placeholder: '0.00',
      inputMode: 'decimal',
      maxLength: 20
    })
  });

  const dateControl = field({
    id: 'tx-date',
    label: 'Date',
    input: el('input', {
      type: 'date',
      className: 'input',
      value: transaction ? transaction.date : (defaults.date || todayISO())
    })
  });

  const categorySelect = select(categoryOptions(state, type), {
    value: transaction ? transaction.categoryId : (defaults.categoryId || '')
  });
  const categoryControl = field({ id: 'tx-category', label: 'Category', input: categorySelect });

  const accountControl = field({
    id: 'tx-account',
    label: 'Account',
    input: select(accountOptions(state, transaction?.accountId), {
      value: transaction ? transaction.accountId : (defaults.accountId || defaultAccountId(state))
    })
  });

  const currencyControl = field({
    id: 'tx-currency',
    label: 'Currency',
    input: select(CURRENCY_CODES.map((code) => ({ value: code, label: code })), {
      value: transaction ? transaction.currency : state.preferences.currency
    })
  });

  const notesControl = field({
    id: 'tx-notes',
    label: 'Notes',
    hint: 'Optional.',
    input: el('textarea', {
      className: 'textarea',
      value: transaction ? (transaction.notes || '') : '',
      attrs: { maxlength: '500', rows: '3' }
    })
  });

  // Switching type swaps the category list, keeping the choice if it still fits.
  const chooser = typeChooser('tx-type', type, (next) => {
    type = next;
    const previous = categorySelect.value;
    clear(categorySelect);
    for (const option of categoryOptions(state, type)) {
      categorySelect.appendChild(el('option', { value: option.value, text: option.label }));
    }
    categorySelect.value = [...categorySelect.options].some((option) => option.value === previous)
      ? previous
      : (categorySelect.options[0] ? categorySelect.options[0].value : '');
  });

  const controls = {
    title: titleControl,
    amount: amountControl,
    date: dateControl,
    categoryId: categoryControl,
    accountId: accountControl
  };

  const form = el('form', { className: 'stack', attrs: { novalidate: true } }, [
    el('div', { className: 'field' }, [
      el('span', { className: 'field__label', text: 'Type' }),
      chooser
    ]),
    titleControl.field,
    el('div', { className: 'field-row' }, [amountControl.field, currencyControl.field]),
    el('div', { className: 'field-row' }, [dateControl.field, categoryControl.field]),
    accountControl.field,
    notesControl.field
  ]);

  function submit(event) {
    if (event) event.preventDefault();
    const current = getState();

    const result = validateTransaction({
      title: titleControl.input.value,
      amount: amountControl.input.value,
      type,
      date: dateControl.input.value,
      categoryId: categorySelect.value,
      accountId: accountControl.input.value,
      currency: currencyControl.input.value,
      notes: notesControl.input.value
    }, current);

    if (!applyErrors(controls, result.errors)) return;

    if (editing) {
      updateTransaction(transaction.id, result.value);
      toast('Transaction updated.');
    } else {
      addTransaction(result.value);
      toast('Transaction added.');
    }

    dialog.close();
    if (onSaved) onSaved();
  }

  form.addEventListener('submit', submit);

  const dialog = openDialog({
    title: editing ? 'Edit transaction' : 'New transaction',
    body: form,
    initialFocus: '#tx-title',
    footer: [
      button('Cancel', { variant: 'ghost', onClick: () => dialog.close() }),
      button(editing ? 'Save changes' : 'Add transaction', { variant: 'primary', onClick: submit })
    ]
  });

  return dialog;
}

/* ============================================================
   Budget
   ============================================================ */

export function openBudgetForm({ budget = null, month = currentMonthKey(), onSaved = null } = {}) {
  const state = getState();
  const editing = Boolean(budget);
  const targetMonth = editing ? budget.month : (isValidMonthKey(month) ? month : currentMonthKey());

  const choices = availableCategories(state, targetMonth, editing ? budget.categoryId : null);

  if (!choices.length && !editing) {
    const dialog = openDialog({
      title: 'Every category is budgeted',
      body: el('p', {
        className: 'text-sm text-2',
        text: `All spending categories already have a budget for ${monthLabel(targetMonth, { long: true })}. `
          + 'Edit an existing budget, or add a new category first.'
      }),
      footer: button('Close', { variant: 'primary', onClick: () => dialog.close() })
    });
    return dialog;
  }

  const categoryControl = field({
    id: 'budget-category',
    label: 'Category',
    input: select(choices.map((category) => ({ value: category.id, label: category.name })), {
      value: editing ? budget.categoryId : (choices[0] ? choices[0].id : '')
    })
  });

  const monthControl = field({
    id: 'budget-month',
    label: 'Month',
    input: select(monthOptions(targetMonth, 6, 6), { value: targetMonth })
  });

  const limitControl = field({
    id: 'budget-limit',
    label: 'Monthly limit',
    hint: `In ${state.preferences.currency}.`,
    input: textInput({
      value: editing ? String(budget.limit) : '',
      placeholder: '400',
      inputMode: 'decimal',
      maxLength: 20
    })
  });

  const controls = { categoryId: categoryControl, month: monthControl, limit: limitControl };

  const form = el('form', { className: 'stack', attrs: { novalidate: true } }, [
    categoryControl.field,
    monthControl.field,
    limitControl.field
  ]);

  function submit(event) {
    if (event) event.preventDefault();

    const result = validateBudget({
      categoryId: categoryControl.input.value,
      month: monthControl.input.value,
      limit: limitControl.input.value
    }, getState(), { existingId: editing ? budget.id : null });

    if (!applyErrors(controls, result.errors)) return;

    if (editing) {
      updateBudget(budget.id, result.value);
      toast('Budget updated.');
    } else {
      addBudget(result.value);
      toast('Budget created.');
    }

    dialog.close();
    if (onSaved) onSaved();
  }

  form.addEventListener('submit', submit);

  const dialog = openDialog({
    title: editing ? 'Edit budget' : 'New budget',
    description: editing ? null : 'One budget per category per month.',
    body: form,
    initialFocus: '#budget-category',
    footer: [
      button('Cancel', { variant: 'ghost', onClick: () => dialog.close() }),
      button(editing ? 'Save changes' : 'Create budget', { variant: 'primary', onClick: submit })
    ]
  });

  return dialog;
}

/* ============================================================
   Recurring item
   ============================================================ */

export function openRecurringForm({ item = null, onSaved = null } = {}) {
  const state = getState();
  const editing = Boolean(item);
  let type = item ? item.type : 'expense';

  const titleControl = field({
    id: 'rec-title',
    label: 'Name',
    input: textInput({ value: item ? item.title : '', placeholder: 'Home broadband' })
  });

  const amountControl = field({
    id: 'rec-amount',
    label: 'Amount',
    input: textInput({
      value: item ? String(item.amount) : '',
      placeholder: '0.00',
      inputMode: 'decimal',
      maxLength: 20
    })
  });

  const frequencyControl = field({
    id: 'rec-frequency',
    label: 'Repeats',
    input: select(FREQUENCIES.map((frequency) => ({ value: frequency, label: FREQUENCY_LABELS[frequency] })), {
      value: item ? item.frequency : 'monthly'
    })
  });

  const intervalControl=field({id:'rec-interval',label:'Every N intervals',hint:'1 is the normal schedule; 2 means every two weeks/months/etc.',input:el('input',{className:'input',type:'number',min:'1',max:'12',step:'1',value:String(item?.interval||1)})});

  const nextDateControl = field({
    id: 'rec-next',
    label: 'Next date',
    input: el('input', {
      type: 'date',
      className: 'input',
      value: item ? item.nextDate : todayISO()
    })
  });

  const endDateControl = field({ id: 'rec-end', label: 'End date (optional)', hint: 'No occurrences after this date.', input: el('input', { type: 'date', className: 'input', value: item?.endDate || '' }) });

  const categorySelect = select(categoryOptions(state, type), {
    value: item ? item.categoryId : ''
  });
  const categoryControl = field({ id: 'rec-category', label: 'Category', input: categorySelect });

  const accountControl = field({
    id: 'rec-account',
    label: 'Account',
    input: select(accountOptions(state, item?.accountId), {
      value: item ? item.accountId : defaultAccountId(state)
    })
  });

  const chooser = typeChooser('rec-type', type, (next) => {
    type = next;
    const previous = categorySelect.value;
    clear(categorySelect);
    for (const option of categoryOptions(state, type)) {
      categorySelect.appendChild(el('option', { value: option.value, text: option.label }));
    }
    categorySelect.value = [...categorySelect.options].some((option) => option.value === previous)
      ? previous
      : (categorySelect.options[0] ? categorySelect.options[0].value : '');
  });

  const controls = {
    title: titleControl,
    amount: amountControl,
    frequency: frequencyControl,
    interval: intervalControl,
    nextDate: nextDateControl,
    endDate: endDateControl,
    categoryId: categoryControl,
    accountId: accountControl
  };

  const form = el('form', { className: 'stack', attrs: { novalidate: true } }, [
    el('div', { className: 'field' }, [
      el('span', { className: 'field__label', text: 'Type' }),
      chooser
    ]),
    titleControl.field,
    el('div', { className: 'field-row' }, [amountControl.field, frequencyControl.field]),
    intervalControl.field,
    el('div', { className: 'field-row' }, [nextDateControl.field, endDateControl.field]),
    categoryControl.field,
    accountControl.field
  ]);

  function submit(event) {
    if (event) event.preventDefault();

    const result = validateRecurring({
      title: titleControl.input.value,
      amount: amountControl.input.value,
      type,
      frequency: frequencyControl.input.value,
      interval: Number(intervalControl.input.value),
      nextDate: nextDateControl.input.value,
      endDate: endDateControl.input.value,
      categoryId: categorySelect.value,
      accountId: accountControl.input.value,
      currency: item ? item.currency : getState().preferences.currency
    }, getState());

    if (!applyErrors(controls, result.errors)) return;

    if (editing) {
      updateRecurring(item.id, result.value);
      toast('Recurring item updated.');
    } else {
      addRecurring(result.value);
      toast('Recurring item added.');
    }

    dialog.close();
    if (onSaved) onSaved();
  }

  form.addEventListener('submit', submit);

  const dialog = openDialog({
    title: editing ? 'Edit recurring item' : 'New recurring item',
    body: form,
    initialFocus: '#rec-title',
    footer: [
      button('Cancel', { variant: 'ghost', onClick: () => dialog.close() }),
      button(editing ? 'Save changes' : 'Add item', { variant: 'primary', onClick: submit })
    ]
  });

  return dialog;
}

/* ============================================================
   Goal
   ============================================================ */

export function openGoalForm({ goal = null, onSaved = null } = {}) {
  const state = getState();
  const editing = Boolean(goal);

  const nameControl = field({
    id: 'goal-name',
    label: 'Goal name',
    input: textInput({ value: goal ? goal.name : '', placeholder: 'Emergency fund', maxLength: 60 })
  });

  const targetControl = field({
    id: 'goal-target',
    label: 'Target amount',
    input: textInput({
      value: goal ? String(goal.targetAmount) : '',
      placeholder: '10000',
      inputMode: 'decimal',
      maxLength: 20
    })
  });

  const currentControl = field({
    id: 'goal-current',
    label: 'Saved so far',
    hint: 'Leave empty to start from zero.',
    input: textInput({
      value: goal ? String(goal.currentAmount) : '',
      placeholder: '0',
      inputMode: 'decimal',
      maxLength: 20
    })
  });

  const dateControl = field({
    id: 'goal-date',
    label: 'Target date',
    hint: 'Optional. Without one, no monthly contribution is suggested.',
    input: el('input', {
      type: 'date',
      className: 'input',
      value: goal && goal.targetDate ? goal.targetDate : ''
    })
  });

  const controls = {
    name: nameControl,
    targetAmount: targetControl,
    currentAmount: currentControl,
    targetDate: dateControl
  };

  const form = el('form', { className: 'stack', attrs: { novalidate: true } }, [
    nameControl.field,
    el('div', { className: 'field-row' }, [targetControl.field, currentControl.field]),
    dateControl.field
  ]);

  function submit(event) {
    if (event) event.preventDefault();

    const result = validateGoal({
      name: nameControl.input.value,
      targetAmount: targetControl.input.value,
      currentAmount: currentControl.input.value,
      targetDate: dateControl.input.value,
      currency: goal ? goal.currency : getState().preferences.currency
    });

    if (!applyErrors(controls, result.errors)) return;

    if (editing) {
      updateGoal(goal.id, result.value);
      toast('Goal updated.');
    } else {
      addGoal(result.value);
      toast('Goal created.');
    }

    dialog.close();
    if (onSaved) onSaved();
  }

  form.addEventListener('submit', submit);

  const dialog = openDialog({
    title: editing ? 'Edit goal' : 'New savings goal',
    body: form,
    initialFocus: '#goal-name',
    footer: [
      button('Cancel', { variant: 'ghost', onClick: () => dialog.close() }),
      button(editing ? 'Save changes' : 'Create goal', { variant: 'primary', onClick: submit })
    ]
  });

  return dialog;
}

/* ============================================================
   Goal contribution
   ============================================================ */

export function openContributionForm({ goal, onSaved = null }) {
  const evaluation = evaluateGoal(goal);

  const amountControl = field({
    id: 'contribution-amount',
    label: 'Amount to add',
    hint: evaluation.remaining > 0
      ? `${formatMoney(evaluation.remaining, goal.currency)} still needed.`
      : 'This goal has already reached its target.',
    input: textInput({ placeholder: '250', inputMode: 'decimal', maxLength: 20 })
  });

  const form = el('form', { className: 'stack', attrs: { novalidate: true } }, [
    el('p', { className: 'text-sm text-2', text: `${goal.name} — ${formatMoney(goal.currentAmount, goal.currency)} of ${formatMoney(goal.targetAmount, goal.currency)} saved.` }),
    amountControl.field
  ]);

  function submit(event) {
    if (event) event.preventDefault();

    const next = addContribution(goal.id, amountControl.input.value);
    if (next === null) {
      amountControl.setError('Enter an amount, for example 250.');
      amountControl.input.focus();
      return;
    }

    toast(`Added to ${goal.name}. Now ${formatMoney(next, goal.currency)}.`);
    dialog.close();
    if (onSaved) onSaved();
  }

  form.addEventListener('submit', submit);

  const dialog = openDialog({
    title: 'Add contribution',
    body: form,
    initialFocus: '#contribution-amount',
    footer: [
      button('Cancel', { variant: 'ghost', onClick: () => dialog.close() }),
      button('Add', { variant: 'primary', onClick: submit })
    ]
  });

  return dialog;
}

/* ============================================================
   Transaction details (read-only)
   ============================================================ */

export function openTransactionDetails(transaction, { onEdit = null } = {}) {
  const state = getState();
  const account = getAccount(state, transaction.accountId);

  const rows = [
    ['Amount', formatMoney(transaction.amount, transaction.currency)],
    ['Type', transaction.type === 'income' ? 'Income' : 'Expense'],
    ['Date', transaction.date],
    ['Account', account.name],
    ['Notes', transaction.notes || '—']
  ];

  const list = el('dl', { className: 'stack' }, rows.flatMap(([term, value]) => [
    el('div', { className: 'row-between' }, [
      el('dt', { className: 'text-sm text-2', text: term }),
      el('dd', { className: 'text-sm', text: value })
    ])
  ]));

  const dialog = openDialog({
    title: transaction.title,
    body: list,
    footer: [
      button('Close', { variant: 'ghost', onClick: () => dialog.close() }),
      onEdit
        ? button('Edit', {
            variant: 'primary',
            onClick: () => { dialog.close(); onEdit(); }
          })
        : null
    ].filter(Boolean)
  });

  return dialog;
}

