/**
 * Static configuration: schema version, enumerations and factory defaults.
 * Nothing here depends on runtime state.
 */

export const APP_NAME = 'Finora';
export const TAGLINE = 'Understand where your money goes. Plan what comes next.';

/** Bump when the persisted shape changes; add a matching step in js/migrations.js. */
export const SCHEMA_VERSION = 5;

export const STORAGE_KEY = 'finora.state';
export const THEME_MIRROR_KEY = 'finora.theme';
export const DB_NAME = 'finora';
export const DB_STORE = 'kv';

export const TX_TYPES = ['income', 'expense'];

export const FREQUENCIES = ['weekly', 'monthly', 'quarterly', 'yearly'];

export const FREQUENCY_LABELS = {
  weekly: 'Weekly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly'
};

export const ACCOUNT_TYPES = ['checking', 'savings', 'card', 'cash'];

export const ACCOUNT_TYPE_LABELS = {
  checking: 'Checking',
  savings: 'Savings',
  card: 'Card',
  cash: 'Cash'
};

/**
 * Currencies Finora formats. No exchange rates are shipped — see
 * README "Limitations". Values in different currencies are never summed.
 */
export const CURRENCIES = {
  USD: { code: 'USD', name: 'US Dollar', locale: 'en-US' },
  EUR: { code: 'EUR', name: 'Euro', locale: 'de-DE' },
  GBP: { code: 'GBP', name: 'Pound Sterling', locale: 'en-GB' },
  AZN: { code: 'AZN', name: 'Azerbaijani Manat', locale: 'az-AZ' }
};

export const CURRENCY_CODES = Object.keys(CURRENCIES);

export const ANALYTICS_PERIODS = [
  { id: '1M', label: '1M', months: 1 },
  { id: '3M', label: '3M', months: 3 },
  { id: '6M', label: '6M', months: 6 },
  { id: '1Y', label: '1Y', months: 12 }
];

/** Budget state thresholds, as a fraction of the limit. */
export const BUDGET_WARN_AT = 0.8;

/** Window used by "upcoming payments", in days. */
export const UPCOMING_WINDOW_DAYS = 30;

export const ROUTES = ['/', '/transactions', '/budgets', '/recurring', '/goals', '/analytics', '/accounts', '/planning', '/debts', '/settings'];

export const NAV_ITEMS = [
  { route: '/',             label: 'Overview',     short: 'Overview', icon: 'grid',      group: 'menu', tab: true },
  { route: '/transactions', label: 'Transactions', short: 'Ledger',   icon: 'ledger',    group: 'menu', tab: true },
  { route: '/budgets',      label: 'Budgets',      short: 'Budgets',  icon: 'wallet',    group: 'menu', tab: true },
  { route: '/recurring',    label: 'Recurring',    short: 'Recurring',icon: 'repeat',    group: 'menu', tab: true },
  { route: '/goals',        label: 'Goals',        short: 'Goals',    icon: 'target',    group: 'menu', tab: false },
  { route: '/analytics',    label: 'Analytics',    short: 'Insights', icon: 'chart',     group: 'menu', tab: false },
  { route: '/accounts', label: 'Accounts', short: 'Accounts', icon: 'wallet', group: 'tools', tab: false },
  { route: '/planning', label: 'Planning', short: 'Planning', icon: 'chart', group: 'tools', tab: false },
  { route: '/debts', label: 'Debts & net worth', short: 'Debts', icon: 'wallet', group: 'tools', tab: false },
  { route: '/settings',     label: 'Settings',     short: 'Settings', icon: 'settings',  group: 'tools', tab: true }
];

/** Categories created for a fresh install. `color` indexes the --cat-N tokens. */
export const DEFAULT_CATEGORIES = [
  { id: 'cat-salary',        name: 'Salary',        kind: 'income',  color: 1, icon: 'briefcase' },
  { id: 'cat-freelance',     name: 'Freelance',     kind: 'income',  color: 6, icon: 'pen' },
  { id: 'cat-other-income',  name: 'Other income',  kind: 'income',  color: 8, icon: 'plus' },

  { id: 'cat-rent',          name: 'Rent',          kind: 'expense', color: 4, icon: 'home' },
  { id: 'cat-groceries',     name: 'Groceries',     kind: 'expense', color: 6, icon: 'basket' },
  { id: 'cat-transport',     name: 'Transport',     kind: 'expense', color: 3, icon: 'car' },
  { id: 'cat-restaurant',    name: 'Restaurants',   kind: 'expense', color: 2, icon: 'cutlery' },
  { id: 'cat-utilities',     name: 'Utilities',     kind: 'expense', color: 5, icon: 'bolt' },
  { id: 'cat-internet',      name: 'Internet',      kind: 'expense', color: 4, icon: 'wifi' },
  { id: 'cat-subscriptions', name: 'Subscriptions', kind: 'expense', color: 5, icon: 'repeat' },
  { id: 'cat-shopping',      name: 'Shopping',      kind: 'expense', color: 7, icon: 'bag' },
  { id: 'cat-health',        name: 'Health',        kind: 'expense', color: 1, icon: 'heart' },
  { id: 'cat-other',         name: 'Other',         kind: 'expense', color: 8, icon: 'dots' }
];

export const DEFAULT_ACCOUNTS = [
  { id: 'acc-current', name: 'Everyday account', type: 'checking', currency: 'USD', openingBalance: 0 },
  { id: 'acc-savings', name: 'Savings',          type: 'savings',  currency: 'USD', openingBalance: 0 },
  { id: 'acc-card',    name: 'Credit card',      type: 'card',     currency: 'USD', openingBalance: 0 }
];

export const DEFAULT_PREFERENCES = {
  currency: 'USD',
  defaultAccountId: 'acc-current',
  theme: 'system',
  language: 'en',
  reminders: false,
  lastBackupDate: null,
  /** 1 = calendar month. Any other day starts the financial month there. */
  monthStartDay: 1,
  onboarded: false,
  /**
   * Local display preference only — not an account name, not an identity.
   * Shown in greetings and the sidebar; never sent anywhere. See js/profile.js.
   */
  displayName: ''
};
