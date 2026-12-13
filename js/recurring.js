/**
 * Recurring items: bills, subscriptions and recurring income.
 *
 * Occurrences are generated on demand from `nextDate` + `frequency` rather
 * than stored, so nothing has to be back-filled when the app has not been
 * opened for a while.
 */

import { commit, getState } from './store.js';
import { addTransaction } from './transactions.js';
import { getCategory } from './categories.js';
import { FREQUENCIES, FREQUENCY_LABELS, UPCOMING_WINDOW_DAYS, TX_TYPES } from './config.js';
import {
  uid,
  roundMoney,
  todayISO,
  addDays,
  parseISODate,
  toISODate,
  isValidISODate,
  parseAmount,
  daysBetween
} from './utils.js';

/** Guard against a runaway loop if a date ever ends up nonsensical. */
const MAX_OCCURRENCES = 400;

/* ============================================================
   Frequency maths
   ============================================================ */

/**
 * Cost per month, normalised across frequencies.
 *   weekly    -> yearly equivalent / 12  (amount * 52 / 12)
 *   monthly   -> amount
 *   quarterly -> amount / 3
 *   yearly    -> amount / 12
 */
export function normalizeInterval(value){return Number.isInteger(value)&&value>=1&&value<=12?value:1;}
export function monthlyEquivalent(amount, frequency, interval=1) {
  const value = (Number.isFinite(amount) ? amount : 0)/normalizeInterval(interval);
  switch (frequency) {
    case 'weekly': return roundMoney((value * 52) / 12);
    case 'quarterly': return roundMoney(value / 3);
    case 'yearly': return roundMoney(value / 12);
    case 'monthly':
    default: return roundMoney(value);
  }
}

export function yearlyEquivalent(amount, frequency, interval=1) {
  const value = (Number.isFinite(amount) ? amount : 0)/normalizeInterval(interval);
  return roundMoney(value * (frequency === 'weekly' ? 52 : frequency === 'quarterly' ? 4 : frequency === 'yearly' ? 1 : 12));
}

export function frequencyLabel(frequency, interval=1) {
  const count=normalizeInterval(interval);
  if(count===1)return FREQUENCY_LABELS[frequency] || FREQUENCY_LABELS.monthly;
  const units={weekly:'weeks',monthly:'months',quarterly:'quarters',yearly:'years'};
  return 'Every '+count+' '+(units[frequency]||'months');
}

/**
 * Adds whole months while keeping the day of month where possible.
 * 31 Jan + 1 month is 28/29 Feb, not 2/3 March.
 */
function addMonthsToDate(date, months, anchorDay = date.getDate()) {
  const day = Math.min(31, Math.max(1, anchorDay));
  const shifted = new Date(date.getFullYear(), date.getMonth() + months, 1);
  const daysInMonth = new Date(shifted.getFullYear(), shifted.getMonth() + 1, 0).getDate();
  shifted.setDate(Math.min(day, daysInMonth));
  return shifted;
}

/** The occurrence after `iso` for a given frequency. */
export function nextOccurrence(iso, frequency, anchorDay, interval=1) {
  const date = parseISODate(iso);
  if (!date) return iso;
  const step=normalizeInterval(interval);
  switch (frequency) {
    case 'weekly': return addDays(iso, 7*step);
    case 'quarterly': return toISODate(addMonthsToDate(date, 3*step, anchorDay));
    case 'yearly': return toISODate(addMonthsToDate(date, 12*step, anchorDay));
    case 'monthly':
    default: return toISODate(addMonthsToDate(date, step, anchorDay));
  }
}

/**
 * Every occurrence of one item within an inclusive date window.
 * @returns {string[]} ISO dates, ascending
 */
export function occurrencesBetween(item, fromISO, toISO) {
  const dates = [];
  if (!isValidISODate(item.nextDate) || !isValidISODate(fromISO) || !isValidISODate(toISO)) return dates;
  if (isValidISODate(item.endDate) && item.endDate < toISO) toISO = item.endDate;
  if (fromISO > toISO) return dates;

  let cursor = item.nextDate;
  const anchorDay = item.anchorDay || Number(item.nextDate.slice(8, 10));

  const interval=normalizeInterval(item.interval);
  // Jump close to the window, even for schedules left behind years ago.
  if(cursor<fromISO){
    if(item.frequency==='weekly'){
      const jumps=Math.max(0,Math.floor(daysBetween(cursor,fromISO)/(7*interval))-1);
      cursor=addDays(cursor,jumps*7*interval);
    }else{
      const start=parseISODate(cursor),from=parseISODate(fromISO);
      const step=({quarterly:3,yearly:12}[item.frequency]||1)*interval;
      const months=(from.getFullYear()-start.getFullYear())*12+from.getMonth()-start.getMonth();
      const jumps=Math.max(0,Math.floor(months/step)-1);
      if(jumps)cursor=toISODate(addMonthsToDate(start,jumps*step,anchorDay));
    }
  }
  let guard = 0;
  while (cursor < fromISO && guard < MAX_OCCURRENCES) {
    const advanced = nextOccurrence(cursor, item.frequency, anchorDay, interval);
    if (advanced === cursor) break;
    cursor = advanced;
    guard += 1;
  }

  if (cursor < fromISO) return dates;
  guard = 0;
  while (cursor <= toISO && guard < MAX_OCCURRENCES) {
    dates.push(cursor);
    const advanced = nextOccurrence(cursor, item.frequency, anchorDay, interval);
    if (advanced === cursor) break;
    cursor = advanced;
    guard += 1;
  }

  return dates;
}

/**
 * The next occurrence that is still ahead.
 *
 * The stored `nextDate` is only an anchor. If Finora has not been opened for
 * months it can sit in the past, and a row reading "Next 3 January" would be
 * wrong; occurrences are always generated forward from the anchor instead.
 */
export function effectiveNextDate(item, fromISO = todayISO()) {
  if (!isValidISODate(item.nextDate)) return item.nextDate;
  if (isValidISODate(item.endDate) && (item.endDate < fromISO || item.endDate < item.nextDate)) return null;
  if (item.nextDate >= fromISO) return item.nextDate;
  const ahead = occurrencesBetween(item, fromISO, addDays(fromISO, 366*normalizeInterval(item.interval)+2));
  return ahead.length ? ahead[0] : (item.endDate ? null : item.nextDate);
}

/* ============================================================
   Selectors
   ============================================================ */

export function activeItems(state) {
  return state.recurringItems.filter((item) => item.active);
}

/**
 * Total monthly cost and income from active recurring items, in the
 * default currency only.
 */
export function monthlyTotals(state) {
  const currency = state.preferences.currency;
  let expense = 0;
  let income = 0;
  let excluded = 0;

  for (const item of activeItems(state)) {
    if (item.endDate && (item.endDate < todayISO() || item.endDate < item.nextDate)) continue;
    if (item.currency !== currency) { excluded += 1; continue; }
    const perMonth = monthlyEquivalent(item.amount, item.frequency, item.interval);
    if (item.type === 'income') income += perMonth;
    else expense += perMonth;
  }

  expense = roundMoney(expense);
  income = roundMoney(income);

  return { expense, income, net: roundMoney(income - expense), currency, excluded };
}

/**
 * Occurrences due in the next `days` days, soonest first.
 * @returns {Array<{item, date, daysAway, paid: boolean, key: string}>}
 */
export function upcomingPayments(state, days = UPCOMING_WINDOW_DAYS, fromISO = todayISO()) {
  const until = addDays(fromISO, Math.max(0, days));
  const paidKeys = new Set(
    state.transactions
      .filter((tx) => tx.recurringId)
      .map((tx) => `${tx.recurringId}|${tx.date}`)
  );

  const rows = [];
  for (const item of activeItems(state)) {
    for (const date of occurrencesBetween(item, fromISO, until)) {
      const key = `${item.id}|${date}`;
      rows.push({
        item,
        date,
        key,
        daysAway: daysBetween(fromISO, date),
        paid: paidKeys.has(key)
      });
    }
  }

  rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.item.title.localeCompare(b.item.title)));
  return rows;
}

/** Splits the list the way the UI groups it. */
export function overduePayments(state, fromISO=todayISO(), lookbackDays=90){
  const days=Math.min(366,Math.max(1,Math.trunc(lookbackDays)||90));
  return upcomingPayments(state,days-1,addDays(fromISO,-days)).filter(row=>!row.paid && row.date<fromISO);
}
export function partitionItems(state) {
  const bills = [];
  const subscriptions = [];
  const income = [];

  for (const item of state.recurringItems) {
    if (item.type === 'income') {
      income.push(item);
      continue;
    }
    const category = getCategory(state, item.categoryId);
    if (category.id === 'cat-subscriptions') subscriptions.push(item);
    else bills.push(item);
  }

  const byDate = (a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    return a.nextDate < b.nextDate ? -1 : a.nextDate > b.nextDate ? 1 : 0;
  };

  return {
    bills: bills.sort(byDate),
    subscriptions: subscriptions.sort(byDate),
    income: income.sort(byDate)
  };
}

/* ============================================================
   Validation and mutations
   ============================================================ */

export function validateRecurring(input, state) {
  const errors = {};

  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title) errors.title = 'Give this item a name.';
  else if (title.length < 2) errors.title = 'Use at least two characters.';

  const amount = parseAmount(input.amount);
  if (amount === null) errors.amount = 'Enter an amount, for example 12.99.';
  else if (amount <= 0) errors.amount = 'The amount must be greater than zero.';

  if (!TX_TYPES.includes(input.type)) errors.type = 'Choose income or expense.';
  if (!FREQUENCIES.includes(input.frequency)) errors.frequency = 'Choose how often this repeats.';
  if(input.interval!==undefined&&(!Number.isInteger(Number(input.interval))||Number(input.interval)<1||Number(input.interval)>12))errors.interval='Choose a whole interval from 1 to 12.';
  if (!isValidISODate(input.nextDate)) errors.nextDate = 'Choose the next date.';
  if (input.endDate && (!isValidISODate(input.endDate) || input.endDate < input.nextDate)) errors.endDate = 'End date must be on or after the next date.';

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
          frequency: input.frequency,
          interval: normalizeInterval(Number(input.interval??1)),
          nextDate: input.nextDate,
          endDate: input.endDate || null,
          categoryId: input.categoryId,
          accountId: input.accountId,
          currency: input.currency || state.preferences.currency,
          notes: typeof input.notes === 'string' ? input.notes.trim() : ''
        }
      : null
  };
}

export function addRecurring(values) {
  const now = new Date().toISOString();
  const item = {
    id: uid('rec'),
    active: true,
    lastPaidDate: null,
    notes: '',
    ...values,
    interval: normalizeInterval(values.interval),
    anchorDay: Number(values.nextDate.slice(8, 10)),
    amount: roundMoney(Math.abs(values.amount)),
    createdAt: now,
    updatedAt: now
  };
  commit((state) => ({ ...state, recurringItems: [...state.recurringItems, item] }));
  return item;
}

export function updateRecurring(id, values) {
  commit((state) => ({
    ...state,
    recurringItems: state.recurringItems.map((item) => (
      item.id === id
        ? {
            ...item,
            ...values,
            interval: normalizeInterval(values.interval??item.interval),
            anchorDay: values.anchorDay ?? (values.nextDate && values.nextDate !== item.nextDate ? Number(values.nextDate.slice(8, 10)) : item.anchorDay || Number(item.nextDate.slice(8, 10))),
            amount: values.amount === undefined ? item.amount : roundMoney(Math.abs(values.amount)),
            updatedAt: new Date().toISOString()
          }
        : item
    ))
  }));
}

export function setActive(id, active) {
  updateRecurring(id, { active: Boolean(active) });
}

export function deleteRecurring(id) {
  const removed = getState().recurringItems.find((item) => item.id === id) || null;
  commit((state) => ({
    ...state,
    recurringItems: state.recurringItems.filter((item) => item.id !== id)
  }));
  return removed;
}

export function restoreRecurring(item) {
  if (!item) return;
  commit((state) => {
    if (state.recurringItems.some((entry) => entry.id === item.id)) return state;
    return { ...state, recurringItems: [...state.recurringItems, item] };
  });
}

/**
 * Records one occurrence as paid: creates the matching transaction and moves
 * the schedule on.
 *
 * Idempotent — a transaction already tagged with this item and date means the
 * occurrence has been paid, so nothing is created and `duplicate` is returned.
 *
 * @returns {{ok: boolean, duplicate?: boolean, transaction?: object}}
 */
export function markOccurrencePaid(itemId, occurrenceDate) {
  const state = getState();
  const item = state.recurringItems.find((entry) => entry.id === itemId);
  if (!item) return { ok: false };
  if (!isValidISODate(occurrenceDate)) return { ok: false };

  const alreadyPaid = state.transactions.some(
    (tx) => tx.recurringId === itemId && tx.date === occurrenceDate
  );
  if (alreadyPaid) return { ok: false, duplicate: true };
  if (item.endDate && occurrenceDate > item.endDate) return { ok: false };
  if(!item.active||!occurrencesBetween(item,occurrenceDate,occurrenceDate).includes(occurrenceDate))return {ok:false};

  const transaction = addTransaction({
    title: item.title,
    amount: item.amount,
    type: item.type,
    date: occurrenceDate,
    categoryId: item.categoryId,
    accountId: item.accountId,
    currency: item.currency,
    notes: item.notes,
    recurringId: item.id
  });

  // Advance the schedule only when the paid occurrence is the one actually due
  // next. Paying a later occurrence early must not skip the ones in between,
  // and back-filling an older one must not rewind the schedule.
  const anchorDay=item.anchorDay||Number(item.nextDate.slice(8,10));
  const paidDates=new Set(getState().transactions.filter(tx=>tx.recurringId===item.id).map(tx=>tx.date));
  let next=item.nextDate,guard=0;
  while(paidDates.has(next)&&guard++<MAX_OCCURRENCES){const advanced=nextOccurrence(next,item.frequency,anchorDay,item.interval);if(advanced===next)break;next=advanced;}
  updateRecurring(item.id,{lastPaidDate:item.lastPaidDate&&item.lastPaidDate>occurrenceDate?item.lastPaidDate:occurrenceDate,anchorDay,nextDate:next});

  return { ok: true, transaction };
}
