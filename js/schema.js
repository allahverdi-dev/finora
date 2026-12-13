/**
 * Canonical state shape, plus the validation boundary.
 *
 * Everything that arrives from storage, a JSON import or a CSV import passes
 * through `normalizeState`. It is written defensively: assume every field is
 * missing, of the wrong type, duplicated or hostile.
 *
 * Guiding rule — repair rather than delete. A record is only dropped when it
 * cannot be made meaningful, and every drop is reported so the UI can tell the
 * user what happened. Nothing is ever removed silently.
 */

import {
  SCHEMA_VERSION,
  TX_TYPES,
  FREQUENCIES,
  ACCOUNT_TYPES,
  CURRENCIES,
  DEFAULT_CATEGORIES,
  DEFAULT_ACCOUNTS,
  DEFAULT_PREFERENCES
} from './config.js';

import {
  uid,
  isPlainObject,
  isFiniteNumber,
  roundMoney,
  clamp,
  isValidISODate,
  isValidMonthKey,
  todayISO,
  currentMonthKey,
  deepClone
} from './utils.js';

import { migrate } from './migrations.js';
import { sanitizeDisplayName, isUsableDisplayName } from './profile.js';

const RECOVERED_CATEGORY_ID = 'cat-recovered';
const RECOVERED_ACCOUNT_ID = 'acc-recovered';

const MAX_TITLE = 120;
const MAX_NOTES = 500;
/** Guards against absurd values from a bad import corrupting every chart. */
const MAX_AMOUNT = 1e12;

/* ============================================================
   Factory
   ============================================================ */

export function createEmptyState() {
  return {
    schemaVersion: SCHEMA_VERSION,
    transactions: [],
    transfers: [],
    debts: [],
    categories: deepClone(DEFAULT_CATEGORIES),
    accounts: deepClone(DEFAULT_ACCOUNTS),
    budgets: [],
    recurringItems: [],
    goals: [],
    preferences: { ...DEFAULT_PREFERENCES },
    ui: {
      currentMonth: currentMonthKey(),
      analyticsPeriod: '6M'
    }
  };
}

/* ============================================================
   Field coercion helpers
   ============================================================ */

function cleanString(value, { max = 200, fallback = '' } = {}) {
  if (typeof value !== 'string') return fallback;
  // Strip control characters; they have no place in a label and can break layout.
  const text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return fallback;
  return text.length > max ? text.slice(0, max) : text;
}

function cleanId(value, prefix) {
  const text = typeof value === 'string' ? value.trim() : '';
  return text && text.length <= 64 ? text : uid(prefix);
}

function cleanEnum(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

function cleanBoolean(value, fallback = false) {
  return typeof value === 'boolean' ? value : fallback;
}

/** Positive money value, or null when unusable. */
function cleanPositiveAmount(value) {
  const number = typeof value === 'string' ? Number(value) : value;
  if (!isFiniteNumber(number)) return null;
  const magnitude = roundMoney(Math.abs(number));
  if (magnitude <= 0 || magnitude > MAX_AMOUNT) return null;
  return magnitude;
}

/**
 * Money value that must already be positive.
 *
 * Unlike `cleanPositiveAmount` this does *not* take the absolute value. A
 * transaction's sign carries meaning (it tells us income from expense), but a
 * budget limit or a savings target of -400 is simply wrong, and silently
 * flipping it to 400 would invent a number the user never entered.
 */
function cleanStrictPositiveAmount(value) {
  const number = typeof value === 'string' ? Number(value) : value;
  if (!isFiniteNumber(number)) return null;
  const rounded = roundMoney(number);
  if (rounded <= 0 || rounded > MAX_AMOUNT) return null;
  return rounded;
}

function cleanSignedAmount(value, fallback = 0) {
  const number = typeof value === 'string' ? Number(value) : value;
  if (!isFiniteNumber(number)) return fallback;
  return clamp(roundMoney(number), -MAX_AMOUNT, MAX_AMOUNT);
}

function cleanTimestamp(value) {
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) return value;
  return new Date().toISOString();
}

function cleanCurrency(value, fallback) {
  return typeof value === 'string' && Object.hasOwn(CURRENCIES,value) ? value : fallback;
}

function toArray(value) {
  return Array.isArray(value) ? value : [];
}

/* ============================================================
   Report
   ============================================================ */

function createReport() {
  return {
    issues: [],
    repaired: 0,
    dropped: 0,
    /** True when anything at all had to be changed. */
    get changed() { return this.repaired > 0 || this.dropped > 0; }
  };
}

function note(report, kind, message, count = 1) {
  if (count <= 0) return;
  report.issues.push({ kind, message, count });
  if (kind === 'dropped') report.dropped += count;
  else report.repaired += count;
}

/* ============================================================
   Entity normalizers
   ============================================================ */

function normalizeAccounts(raw, report, fallbackCurrency) {
  const seen = new Set();
  const accounts = [];
  let dropped = 0;
  let repaired = 0;

  for (const entry of toArray(raw)) {
    if (!isPlainObject(entry)) { dropped += 1; continue; }

    let id = cleanId(entry.id, 'acc');
    if (seen.has(id)) { id = uid('acc'); repaired += 1; }
    seen.add(id);

    const name = cleanString(entry.name, { max: 60 });
    if (!name) { repaired += 1; }

    accounts.push({
      id,
      name: name || 'Account',
      type: cleanEnum(entry.type, ACCOUNT_TYPES, 'checking'),
      currency: cleanCurrency(entry.currency, fallbackCurrency),
      archived: cleanBoolean(entry.archived, false),
      openingBalance: cleanSignedAmount(entry.openingBalance, 0)
    });
  }

  if (!accounts.length) {
    accounts.push(...deepClone(DEFAULT_ACCOUNTS).map((account) => ({
      ...account,
      currency: fallbackCurrency
    })));
    note(report, 'repaired', 'No usable accounts were found, so the default accounts were restored.');
  }

  if (accounts.length && accounts.every(a=>a.archived)) { accounts[0].archived=false; repaired++; }
  note(report, 'dropped', 'Some account records were not objects and were removed.', dropped);
  note(report, 'repaired', 'Some accounts had a duplicate id or a missing name and were repaired.', repaired);
  return accounts;
}

function normalizeCategories(raw, report) {
  const seen = new Set();
  const categories = [];
  let dropped = 0;
  let repaired = 0;

  for (const entry of toArray(raw)) {
    if (!isPlainObject(entry)) { dropped += 1; continue; }

    let id = cleanId(entry.id, 'cat');
    if (seen.has(id)) { id = uid('cat'); repaired += 1; }
    seen.add(id);

    const name = cleanString(entry.name, { max: 40 });
    if (!name) repaired += 1;

    const color = isFiniteNumber(entry.color) ? clamp(Math.trunc(entry.color), 1, 8) : 8;

    categories.push({
      id,
      name: name || 'Category',
      kind: cleanEnum(entry.kind, ['income', 'expense'], 'expense'),
      color,
      icon: cleanString(entry.icon, { max: 24, fallback: 'dots' })
    });
  }

  if (!categories.length) {
    categories.push(...deepClone(DEFAULT_CATEGORIES));
    note(report, 'repaired', 'No usable categories were found, so the default set was restored.');
  }

  note(report, 'dropped', 'Some category records were not objects and were removed.', dropped);
  note(report, 'repaired', 'Some categories had a duplicate id or a missing name and were repaired.', repaired);
  return categories;
}

/** Lazily adds the placeholder used when a reference cannot be resolved. */
function ensureRecoveredCategory(categories, kind) {
  const existing = categories.find((category) => category.id === RECOVERED_CATEGORY_ID);
  if (existing) return existing;
  const category = {
    id: RECOVERED_CATEGORY_ID,
    name: 'Uncategorised',
    kind: kind === 'income' ? 'income' : 'expense',
    color: 8,
    icon: 'dots'
  };
  categories.push(category);
  return category;
}

function ensureRecoveredAccount(accounts, currency) {
  const existing = accounts.find((account) => account.id === RECOVERED_ACCOUNT_ID);
  if (existing) return existing;
  const account = {
    id: RECOVERED_ACCOUNT_ID,
    name: 'Unassigned',
    type: 'checking',
    currency,
    openingBalance: 0
  };
  accounts.push(account);
  return account;
}

function normalizeTransactions(raw, report, context) {
  const { categories, accounts, fallbackCurrency } = context;
  const categoryIds = new Set(categories.map((category) => category.id));
  const accountIds = new Set(accounts.map((account) => account.id));

  const seen = new Set();
  const transactions = [];
  let droppedShape = 0;
  let droppedAmount = 0;
  let duplicateIds = 0;
  let badDates = 0;
  let missingRefs = 0;
  let missingTitles = 0;

  for (const entry of toArray(raw)) {
    if (!isPlainObject(entry)) { droppedShape += 1; continue; }

    const amount = cleanPositiveAmount(entry.amount);
    if (amount === null) { droppedAmount += 1; continue; }

    let id = cleanId(entry.id, 'tx');
    if (seen.has(id)) { id = uid('tx'); duplicateIds += 1; }
    seen.add(id);

    // A negative amount on an untyped record is a strong signal of an expense.
    const signHint = isFiniteNumber(entry.amount) && entry.amount < 0 ? 'expense' : null;
    const type = TX_TYPES.includes(entry.type) ? entry.type : (signHint || 'expense');

    let date = entry.date;
    if (!isValidISODate(date)) {
      // Fall back to the creation timestamp before giving up and using today.
      const created = typeof entry.createdAt === 'string' ? entry.createdAt.slice(0, 10) : '';
      date = isValidISODate(created) ? created : todayISO();
      badDates += 1;
    }

    let categoryId = typeof entry.categoryId === 'string' ? entry.categoryId : '';
    if (!categoryIds.has(categoryId)) {
      const recovered = ensureRecoveredCategory(categories, type);
      categoryIds.add(recovered.id);
      categoryId = recovered.id;
      missingRefs += 1;
    }

    let accountId = typeof entry.accountId === 'string' ? entry.accountId : '';
    if (!accountIds.has(accountId)) {
      const recovered = ensureRecoveredAccount(accounts, fallbackCurrency);
      accountIds.add(recovered.id);
      accountId = recovered.id;
      missingRefs += 1;
    }

    const title = cleanString(entry.title, { max: MAX_TITLE });
    if (!title) missingTitles += 1;

    const createdAt = cleanTimestamp(entry.createdAt);

    transactions.push({
      id,
      type,
      title: title || 'Untitled transaction',
      amount,
      currency: cleanCurrency(entry.currency, fallbackCurrency),
      categoryId,
      accountId,
      date,
      notes: cleanString(entry.notes, { max: MAX_NOTES }),
      recurringId: typeof entry.recurringId === 'string' && entry.recurringId ? entry.recurringId : null,
      createdAt,
      updatedAt: cleanTimestamp(entry.updatedAt || createdAt)
    });
  }

  note(report, 'dropped', 'Transactions that were not records were removed.', droppedShape);
  note(report, 'dropped', 'Transactions without a usable amount were removed.', droppedAmount);
  note(report, 'repaired', 'Transactions sharing an id were given new ids.', duplicateIds);
  note(report, 'repaired', 'Transactions with an unreadable date were moved to their creation date.', badDates);
  note(report, 'repaired', 'Transactions pointing at a missing category or account were reassigned.', missingRefs);
  note(report, 'repaired', 'Transactions without a title were labelled "Untitled transaction".', missingTitles);

  return transactions;
}

function normalizeBudgets(raw, report, categories) {
  const categoryIds = new Set(categories.map((category) => category.id));
  /** One budget per category per month. Later entries win. */
  const byKey = new Map();
  let dropped = 0;
  let duplicates = 0;

  for (const entry of toArray(raw)) {
    if (!isPlainObject(entry)) { dropped += 1; continue; }

    const limit = cleanStrictPositiveAmount(entry.limit);
    const month = isValidMonthKey(entry.month) ? entry.month : null;
    const categoryId = typeof entry.categoryId === 'string' ? entry.categoryId : '';

    // A budget for a category that no longer exists has no meaning.
    if (limit === null || !month || !categoryIds.has(categoryId)) { dropped += 1; continue; }

    const key = `${categoryId}|${month}`;
    if (byKey.has(key)) duplicates += 1;

    byKey.set(key, {
      id: cleanId(entry.id, 'bud'),
      categoryId,
      month,
      limit,
      createdAt: cleanTimestamp(entry.createdAt),
      updatedAt: cleanTimestamp(entry.updatedAt || entry.createdAt)
    });
  }

  note(report, 'dropped', 'Budgets with an invalid month, limit or category were removed.', dropped);
  note(report, 'repaired', 'Duplicate budgets for the same category and month were merged.', duplicates);
  return [...byKey.values()];
}

function normalizeRecurring(raw, report, context) {
  const { categories, accounts, fallbackCurrency } = context;
  const categoryIds = new Set(categories.map((category) => category.id));
  const accountIds = new Set(accounts.map((account) => account.id));

  const seen = new Set();
  const items = [];
  let dropped = 0;
  let repaired = 0;

  for (const entry of toArray(raw)) {
    if (!isPlainObject(entry)) { dropped += 1; continue; }

    const amount = cleanPositiveAmount(entry.amount);
    if (amount === null) { dropped += 1; continue; }

    let id = cleanId(entry.id, 'rec');
    if (seen.has(id)) { id = uid('rec'); repaired += 1; }
    seen.add(id);

    const type = cleanEnum(entry.type, TX_TYPES, 'expense');

    let nextDate = entry.nextDate;
    if (!isValidISODate(nextDate)) {
      nextDate = todayISO();
      repaired += 1;
    }

    let categoryId = typeof entry.categoryId === 'string' ? entry.categoryId : '';
    if (!categoryIds.has(categoryId)) {
      const recovered = ensureRecoveredCategory(categories, type);
      categoryIds.add(recovered.id);
      categoryId = recovered.id;
      repaired += 1;
    }

    let accountId = typeof entry.accountId === 'string' ? entry.accountId : '';
    if (!accountIds.has(accountId)) {
      const recovered = ensureRecoveredAccount(accounts, fallbackCurrency);
      accountIds.add(recovered.id);
      accountId = recovered.id;
      repaired += 1;
    }

    const title = cleanString(entry.title, { max: MAX_TITLE });

    items.push({
      id,
      type,
      title: title || 'Untitled item',
      amount,
      currency: cleanCurrency(entry.currency, fallbackCurrency),
      categoryId,
      accountId,
      frequency: cleanEnum(entry.frequency, FREQUENCIES, 'monthly'),
      interval: Number.isInteger(entry.interval)&&entry.interval>=1&&entry.interval<=12?entry.interval:1,
      nextDate,
      endDate: isValidISODate(entry.endDate) ? entry.endDate : null,
      anchorDay: Number.isInteger(entry.anchorDay) && entry.anchorDay >= 1 && entry.anchorDay <= 31 ? entry.anchorDay : Number(nextDate.slice(8, 10)),
      active: cleanBoolean(entry.active, true),
      /** Guards against paying the same occurrence twice. */
      lastPaidDate: isValidISODate(entry.lastPaidDate) ? entry.lastPaidDate : null,
      notes: cleanString(entry.notes, { max: MAX_NOTES }),
      createdAt: cleanTimestamp(entry.createdAt),
      updatedAt: cleanTimestamp(entry.updatedAt || entry.createdAt)
    });
  }

  note(report, 'dropped', 'Recurring items without a usable amount were removed.', dropped);
  note(report, 'repaired', 'Recurring items with a missing date or reference were repaired.', repaired);
  return items;
}

function normalizeTransfers(raw, report, accounts) {
  const index = new Map(accounts.map(a => [a.id, a]));
  const seen = new Set();
  const transfers = [];
  let dropped = 0;
  for (const entry of toArray(raw)) {
    if (!isPlainObject(entry)) { dropped++; continue; }
    const from = index.get(entry.fromAccountId);
    const to = index.get(entry.toAccountId);
    const amount = cleanStrictPositiveAmount(entry.amount);
    const received = from?.currency === to?.currency ? amount : cleanStrictPositiveAmount(entry.receivedAmount);
    if (!from || !to || from.id === to.id || received === null ||
        amount === null || !isValidISODate(entry.date)) { dropped++; continue; }
    let id = cleanId(entry.id, 'trf');
    if (seen.has(id)) id = uid('trf');
    seen.add(id);
    transfers.push({ id, fromAccountId: from.id, toAccountId: to.id, currency: from.currency,
      amount, receivedAmount: received, toCurrency: to.currency, date: entry.date, notes: cleanString(entry.notes, { max: MAX_NOTES }),
      createdAt: cleanTimestamp(entry.createdAt) });
  }
  note(report, 'dropped', 'Transfers with invalid amounts, dates or account references were removed.', dropped);
  return transfers;
}

function normalizeDebts(raw, report, accounts, transactions) {
  const seen = new Set(), rows = [];
  const paymentIds = new Set(), linkedIds = new Set();
  let dropped = 0, invalidPayments = 0;
  for (const entry of toArray(raw)) {
    if (!isPlainObject(entry)) { dropped++; continue; }
    const original = cleanStrictPositiveAmount(entry.original);
    const currency = cleanCurrency(entry.currency, null);
    if (original === null || !currency || !['owed','receivable'].includes(entry.kind)) { dropped++; continue; }
    const remaining = cleanSignedAmount(entry.remaining, original);
    if (remaining < 0 || remaining > original) { dropped++; continue; }
    let id = cleanId(entry.id,'debt');
    if(seen.has(id)) id=uid('debt');
    seen.add(id);
    const payments=[];let principalTotal=0;
    for(const p of toArray(entry.payments)){
      if(!isPlainObject(p)){invalidPayments++;continue;}
      const principal=cleanSignedAmount(p.principal,-1),interest=cleanSignedAmount(p.interest,-1);
      const account=accounts.find(a=>a.id===p.accountId&&a.currency===currency);
      const tx=transactions.find(t=>t.id===p.interestTransactionId);
      const validInterest=interest===0?!p.interestTransactionId:tx&&tx.amount===interest&&tx.accountId===p.accountId&&tx.currency===currency&&tx.date===p.date&&tx.type===(entry.kind==='owed'?'expense':'income')&&!linkedIds.has(tx.id);
      if(!account||principal<0||interest<0||(principal===0&&interest===0)||!isValidISODate(p.date)||!validInterest||roundMoney(principalTotal+principal+remaining)>original){invalidPayments++;continue;}
      let paymentId=cleanId(p.id,'dp');if(paymentIds.has(paymentId))paymentId=uid('dp');paymentIds.add(paymentId);
      if(tx)linkedIds.add(tx.id);principalTotal=roundMoney(principalTotal+principal);
      payments.push({id:paymentId,accountId:account.id,principal,interest,date:p.date,interestTransactionId:interest>0?tx.id:null,createdAt:cleanTimestamp(p.createdAt)});
    }
    rows.push({id, title:cleanString(entry.title,{max:120,fallback:'Debt'}),kind:entry.kind,currency,original,remaining,payments,
      dueDate:isValidISODate(entry.dueDate)?entry.dueDate:null,notes:cleanString(entry.notes,{max:MAX_NOTES}),createdAt:cleanTimestamp(entry.createdAt)});
  }
  note(report,'dropped','Invalid debt records were removed.',dropped);
  note(report,'dropped','Invalid debt payments were removed; review debt and account balances.',invalidPayments);
  return rows;
}

function normalizeGoals(raw, report) {
  const seen = new Set();
  const goals = [];
  let dropped = 0;
  let repaired = 0;

  for (const entry of toArray(raw)) {
    if (!isPlainObject(entry)) { dropped += 1; continue; }

    const targetAmount = cleanStrictPositiveAmount(entry.targetAmount);
    if (targetAmount === null) { dropped += 1; continue; }

    let id = cleanId(entry.id, 'goal');
    if (seen.has(id)) { id = uid('goal'); repaired += 1; }
    seen.add(id);

    // Saved-so-far may legitimately be zero, but never negative.
    let currentAmount = cleanSignedAmount(entry.currentAmount, 0);
    if (currentAmount < 0) { currentAmount = 0; repaired += 1; }

    const name = cleanString(entry.name, { max: 60 });
    if (!name) repaired += 1;

    // A goal without a target date is valid — it simply has no deadline.
    const targetDate = isValidISODate(entry.targetDate) ? entry.targetDate : null;
    if (entry.targetDate && !targetDate) repaired += 1;

    goals.push({
      id,
      name: name || 'Savings goal',
      targetAmount,
      currentAmount: roundMoney(Math.min(currentAmount, MAX_AMOUNT)),
      currency: cleanCurrency(entry.currency, undefined),
      targetDate,
      createdAt: cleanTimestamp(entry.createdAt),
      updatedAt: cleanTimestamp(entry.updatedAt || entry.createdAt)
    });
  }

  note(report, 'dropped', 'Goals without a usable target amount were removed.', dropped);
  note(report, 'repaired', 'Goals with a duplicate id, negative balance or bad date were repaired.', repaired);
  return goals;
}

/**
 * @param {boolean} hasData whether the state carries any user records —
 *   see the note on `onboarded` below
 * @param {object} report
 */
function normalizePreferences(raw, accounts, hasData, report) {
  const source = isPlainObject(raw) ? raw : {};
  const currency = cleanCurrency(source.currency, DEFAULT_PREFERENCES.currency);

  let defaultAccountId = typeof source.defaultAccountId === 'string' ? source.defaultAccountId : '';
  if (!accounts.some((account) => account.id === defaultAccountId && !account.archived)) {
    defaultAccountId = accounts.find(a=>!a.archived)?.id || '';
  }

  const monthStartDay = isFiniteNumber(source.monthStartDay)
    ? clamp(Math.trunc(source.monthStartDay), 1, 28)
    : DEFAULT_PREFERENCES.monthStartDay;

  // A display name is cleaned up rather than rejected outright — control
  // characters stripped, whitespace collapsed, length capped — but if what
  // is left is too short to greet anyone with, it is cleared rather than
  // kept. A cleared name simply re-triggers the "what should we call you"
  // step on next launch; it never blocks the app or loses other data.
  const originalName = typeof source.displayName === 'string' ? source.displayName : '';
  const sanitizedName = sanitizeDisplayName(originalName);
  const displayName = isUsableDisplayName(sanitizedName) ? sanitizedName : '';
  if (originalName && !displayName) {
    note(report, 'repaired', 'The saved display name could not be used and was cleared.');
  } else if (originalName && sanitizedName !== originalName) {
    note(report, 'repaired', 'The saved display name contained invalid characters and was cleaned up.');
  }

  return {
    currency,
    defaultAccountId,
    language: cleanEnum(source.language, ['en','az','tr','ru'], 'en'),
    reminders: cleanBoolean(source.reminders,false),
    lastBackupDate: isValidISODate(source.lastBackupDate)?source.lastBackupDate:null,
    theme: cleanEnum(source.theme, ['system', 'light', 'dark'], DEFAULT_PREFERENCES.theme),
    monthStartDay,
    displayName,
    /**
     * If preferences were lost or corrupted but records survived, the user has
     * plainly used Finora before. Defaulting to `false` here would drop them
     * back onto the welcome screen with their recovered data hidden behind it,
     * where one click on "Start with demo data" would destroy it.
     */
    onboarded: cleanBoolean(source.onboarded, hasData)
  };
}

function normalizeUi(raw) {
  const source = isPlainObject(raw) ? raw : {};
  return {
    currentMonth: isValidMonthKey(source.currentMonth) ? source.currentMonth : currentMonthKey(),
    analyticsPeriod: cleanEnum(source.analyticsPeriod, ['1M', '3M', '6M', '1Y'], '6M')
  };
}

/* ============================================================
   Entry point
   ============================================================ */

/**
 * Turns anything at all into a valid application state.
 *
 * @param {unknown} raw
 * @returns {{state: object, report: {issues: Array, repaired: number, dropped: number, changed: boolean},
 *   recovered: boolean}}
 *   `recovered` is true when the input was unusable and defaults were substituted.
 */
export function normalizeState(raw) {
  const report = createReport();

  if (!isPlainObject(raw)) {
    return { state: createEmptyState(), report, recovered: true };
  }

  const migrated = migrate(raw, report);

  const preliminaryCurrency = cleanCurrency(
    isPlainObject(migrated.preferences) ? migrated.preferences.currency : undefined,
    DEFAULT_PREFERENCES.currency
  );

  const accounts = normalizeAccounts(migrated.accounts, report, preliminaryCurrency);
  const categories = normalizeCategories(migrated.categories, report);
  const context = { categories, accounts, fallbackCurrency: preliminaryCurrency };

  const transactions = normalizeTransactions(migrated.transactions, report, context);
  const transfers = normalizeTransfers(migrated.transfers, report, accounts);
  const debts = normalizeDebts(migrated.debts, report, accounts, transactions);
  const recurringItems = normalizeRecurring(migrated.recurringItems, report, context);
  const budgets = normalizeBudgets(migrated.budgets, report, categories);
  const goals = normalizeGoals(migrated.goals, report);

  const hasData = Boolean(
    transactions.length || transfers.length || debts.length || budgets.length || recurringItems.length || goals.length
  );
  const preferences = normalizePreferences(migrated.preferences, accounts, hasData, report);

  // Goals inherit the default currency when they do not carry one.
  for (const goal of goals) {
    if (!goal.currency) goal.currency = preferences.currency;
  }

  // A recurring item can point at an occurrence far in the past if the app was
  // closed for a long time. Roll it forward so "upcoming" stays meaningful.
  const state = {
    schemaVersion: SCHEMA_VERSION,
    transactions,
    transfers,
    debts,
    categories,
    accounts,
    budgets,
    recurringItems,
    goals,
    preferences,
    ui: normalizeUi(migrated.ui)
  };

  return { state, report, recovered: false };
}

/** Used by the JSON import path, which needs the same guarantees. */
export function normalizeImportedBackup(raw) {
  const payload = isPlainObject(raw) && isPlainObject(raw.data) ? raw.data : raw;
  return normalizeState(payload);
}

export { RECOVERED_CATEGORY_ID, RECOVERED_ACCOUNT_ID, MAX_AMOUNT };

