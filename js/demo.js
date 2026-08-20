/**
 * Demo data.
 *
 * Generated relative to today so the dashboard and analytics are meaningful
 * the moment it is loaded, in any month of any year. A seeded generator keeps
 * amounts irregular — real spending is not a round number repeated twelve
 * times — while staying reproducible.
 *
 * Merchant names are deliberately generic. No real bank, card issuer or
 * subscription service is named, and no invented account numbers appear.
 */

import { createEmptyState } from './schema.js';
import {
  uid,
  roundMoney,
  toISODate,
  addDays,
  todayISO,
  currentMonthKey,
  addMonths,
  monthRange,
  parseISODate
} from './utils.js';

const MONTHS_OF_HISTORY = 9;

/* ============================================================
   Seeded generator
   ============================================================ */

function mulberry32(seed) {
  let state = seed >>> 0;
  return function random() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ============================================================
   Merchant pools
   ============================================================ */

const MERCHANTS = {
  'cat-groceries': [
    'Corner Market', 'Green Grocer', 'Weekly food shop', 'Neighbourhood Market',
    'Farmers market', 'Bakery on Mill Street'
  ],
  'cat-restaurant': [
    'Lunch with the team', 'Ramen bar', 'Coffee and pastry', 'Pizza night',
    'Sunday brunch', 'Noodle house', 'The Old Quarter Restaurant and Wine Bar'
  ],
  'cat-transport': [
    'Transit top-up', 'Fuel', 'Taxi home', 'Parking', 'Train ticket', 'Bike service'
  ],
  'cat-shopping': [
    'Winter jacket', 'Running shoes', 'Kitchen shelf', 'Headphones',
    'Birthday present', 'Desk lamp'
  ],
  'cat-health': [
    'Pharmacy', 'Dental check-up', 'Physiotherapy', 'Eye test'
  ],
  'cat-utilities': [
    'Electricity', 'Water and waste', 'Heating'
  ]
};

/** [minimum, maximum] for a single purchase in each category. */
const RANGES = {
  'cat-groceries': [18, 96],
  'cat-restaurant': [8.5, 58],
  'cat-transport': [2.8, 64],
  'cat-shopping': [16, 240],
  'cat-health': [12, 95],
  'cat-utilities': [58, 148]
};

/** Roughly how many purchases land in a month, per category. */
const FREQUENCY = {
  'cat-groceries': [4, 7],
  'cat-restaurant': [3, 8],
  'cat-transport': [4, 9],
  'cat-shopping': [0, 3],
  'cat-health': [0, 2],
  'cat-utilities': [1, 1]
};

/* ============================================================
   Builder
   ============================================================ */

/**
 * @param {{displayName?: string}} [options] carries forward the name a user
 *   just entered during onboarding, or when resetting to demo data from
 *   Settings — loading demo data must never erase who is using the app.
 * @returns {object} a complete, already-valid state
 */
export function buildDemoState({ displayName = '' } = {}) {
  const random = mulberry32(20260820);
  const state = createEmptyState();
  const currency = state.preferences.currency;
  const today = todayISO();

  const pick = (list) => list[Math.floor(random() * list.length)];
  const between = (min, max) => min + random() * (max - min);
  const money = (min, max) => roundMoney(between(min, max));
  const countBetween = ([min, max]) => Math.round(between(min, max));

  const transactions = [];
  const now = new Date().toISOString();

  const push = (values) => {
    // Never create a transaction dated in the future.
    if (values.date > today) return;
    transactions.push({
      id: uid('tx'),
      currency,
      notes: '',
      recurringId: null,
      createdAt: now,
      updatedAt: now,
      ...values
    });
  };

  /** A day inside the given month, avoiding the future. */
  const dayIn = (monthKey, day) => {
    const { start, end } = monthRange(monthKey, 1);
    const startDate = parseISODate(start);
    const target = new Date(startDate.getFullYear(), startDate.getMonth(), day);
    const iso = toISODate(target);
    return iso > end ? end : iso;
  };

  const months = [];
  for (let offset = MONTHS_OF_HISTORY - 1; offset >= 0; offset -= 1) {
    months.push(addMonths(currentMonthKey(), -offset));
  }

  months.forEach((monthKey, index) => {
    // --- Income: a salary that rises once part-way through the history.
    const raise = index >= MONTHS_OF_HISTORY - 4 ? 265 : 0;
    push({
      type: 'income',
      title: 'Monthly salary',
      amount: roundMoney(4180 + raise + between(-18, 22)),
      categoryId: 'cat-salary',
      accountId: 'acc-current',
      date: dayIn(monthKey, 1),
      notes: 'Net pay'
    });

    // Freelance work turns up now and then, not every month.
    if (random() < 0.38) {
      push({
        type: 'income',
        title: 'Freelance design work',
        amount: money(340, 1450),
        categoryId: 'cat-freelance',
        accountId: 'acc-current',
        date: dayIn(monthKey, Math.round(between(9, 24)))
      });
    }

    // --- Fixed monthly commitments
    push({
      type: 'expense',
      title: 'Flat rent',
      amount: 1450,
      categoryId: 'cat-rent',
      accountId: 'acc-current',
      date: dayIn(monthKey, 3)
    });

    push({
      type: 'expense',
      title: 'Home broadband',
      amount: 39.99,
      categoryId: 'cat-internet',
      accountId: 'acc-current',
      date: dayIn(monthKey, 8)
    });

    push({
      type: 'expense',
      title: 'Streaming subscription',
      amount: 12.99,
      categoryId: 'cat-subscriptions',
      accountId: 'acc-card',
      date: dayIn(monthKey, 14)
    });

    push({
      type: 'expense',
      title: 'Cloud storage',
      amount: 2.49,
      categoryId: 'cat-subscriptions',
      accountId: 'acc-card',
      date: dayIn(monthKey, 21)
    });

    // --- Variable spending
    for (const [categoryId, range] of Object.entries(RANGES)) {
      const count = countBetween(FREQUENCY[categoryId]);
      for (let i = 0; i < count; i += 1) {
        push({
          type: 'expense',
          title: pick(MERCHANTS[categoryId]),
          amount: money(range[0], range[1]),
          categoryId,
          accountId: random() < 0.45 ? 'acc-card' : 'acc-current',
          date: dayIn(monthKey, Math.round(between(2, 27)))
        });
      }
    }

    // A once-a-year insurance bill, and one genuinely large purchase, so the
    // charts and the ledger both have to cope with an outlier.
    if (index === MONTHS_OF_HISTORY - 6) {
      push({
        type: 'expense',
        title: 'Annual home contents insurance',
        amount: 486.4,
        categoryId: 'cat-other',
        accountId: 'acc-current',
        date: dayIn(monthKey, 17),
        notes: 'Paid yearly'
      });
    }
    if (index === MONTHS_OF_HISTORY - 3) {
      push({
        type: 'expense',
        title: 'Replacement laptop',
        amount: 1899,
        categoryId: 'cat-shopping',
        accountId: 'acc-card',
        date: dayIn(monthKey, 11),
        notes: 'Old one finally gave up'
      });
    }
  });

  // Deliberately no "transfer to savings" rows. Finora models income and
  // expenses only, so a transfer would have to be recorded as spending — which
  // would remove the money from the total balance and understate the savings
  // rate. Moving money between your own accounts is neither, so the demo data
  // does not pretend otherwise.

  state.transactions = transactions.sort((a, b) => (a.date < b.date ? 1 : -1));

  state.accounts = state.accounts.map((account) => {
    if (account.id === 'acc-savings') return { ...account, openingBalance: 9250 };
    if (account.id === 'acc-current') return { ...account, openingBalance: 2400 };
    return account;
  });

  /* --- Budgets: this month and last, so month-switching shows both --- */
  const thisMonth = currentMonthKey();
  const lastMonth = addMonths(thisMonth, -1);
  const limits = [
    ['cat-rent', 1500],
    ['cat-groceries', 520],
    ['cat-restaurant', 260],
    ['cat-transport', 190],
    ['cat-shopping', 300],
    ['cat-utilities', 165],
    ['cat-health', 120]
  ];

  state.budgets = [thisMonth, lastMonth].flatMap((month) => limits.map(([categoryId, limit]) => ({
    id: uid('bud'),
    categoryId,
    month,
    limit,
    createdAt: now,
    updatedAt: now
  })));

  /* --- Recurring items --- */
  const soon = (days) => addDays(today, days);
  state.recurringItems = [
    {
      title: 'Flat rent', amount: 1450, type: 'expense', frequency: 'monthly',
      categoryId: 'cat-rent', accountId: 'acc-current', nextDate: soon(6), active: true
    },
    {
      title: 'Home broadband', amount: 39.99, type: 'expense', frequency: 'monthly',
      categoryId: 'cat-internet', accountId: 'acc-current', nextDate: soon(11), active: true
    },
    {
      title: 'Streaming subscription', amount: 12.99, type: 'expense', frequency: 'monthly',
      categoryId: 'cat-subscriptions', accountId: 'acc-card', nextDate: soon(17), active: true
    },
    {
      title: 'Cloud storage', amount: 2.49, type: 'expense', frequency: 'monthly',
      categoryId: 'cat-subscriptions', accountId: 'acc-card', nextDate: soon(24), active: true
    },
    {
      title: 'Music subscription', amount: 99, type: 'expense', frequency: 'yearly',
      categoryId: 'cat-subscriptions', accountId: 'acc-card', nextDate: soon(72), active: true,
      notes: 'Yearly plan works out cheaper than monthly'
    },
    {
      title: 'Transit pass', amount: 26.5, type: 'expense', frequency: 'weekly',
      categoryId: 'cat-transport', accountId: 'acc-current', nextDate: soon(3), active: true
    },
    {
      title: 'Contents insurance', amount: 121.6, type: 'expense', frequency: 'quarterly',
      categoryId: 'cat-other', accountId: 'acc-current', nextDate: soon(41), active: true
    },
    {
      title: 'Gym membership', amount: 34, type: 'expense', frequency: 'monthly',
      categoryId: 'cat-health', accountId: 'acc-card', nextDate: soon(19), active: false,
      notes: 'Paused over the summer'
    },
    {
      title: 'Monthly salary', amount: 4445, type: 'income', frequency: 'monthly',
      categoryId: 'cat-salary', accountId: 'acc-current', nextDate: soon(9), active: true
    }
  ].map((item) => ({
    id: uid('rec'),
    currency,
    notes: '',
    lastPaidDate: null,
    createdAt: now,
    updatedAt: now,
    ...item
  }));

  /* --- Goals: one long-dated, one near, one already met, one open-ended --- */
  state.goals = [
    {
      name: 'Emergency fund', targetAmount: 12000, currentAmount: 7350,
      targetDate: addDays(today, 310)
    },
    {
      name: 'Replacement bike', targetAmount: 1400, currentAmount: 1400,
      targetDate: addDays(today, 45)
    },
    {
      name: 'Trip next spring', targetAmount: 3200, currentAmount: 1180,
      targetDate: addDays(today, 205)
    },
    {
      // Deliberately has no deadline, to exercise that path in the UI.
      name: 'Home deposit', targetAmount: 28000, currentAmount: 4260,
      targetDate: null
    }
  ].map((goal) => ({
    id: uid('goal'),
    currency,
    createdAt: now,
    updatedAt: now,
    ...goal
  }));

  state.preferences = { ...state.preferences, onboarded: true, displayName };
  return state;
}
