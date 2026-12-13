/**
 * Account lookups and balances.
 *
 * Balances are computed per currency and never combined. Finora ships no
 * exchange rates (see README "Limitations"), so summing a USD account with a
 * EUR account would invent a number the user cannot verify.
 */

import { ACCOUNT_TYPE_LABELS } from './config.js';
import { roundMoney, toMinor, fromMinor } from './utils.js';

export function getAccount(state, accountId) {
  const found = state.accounts.find((account) => account.id === accountId);
  return found || { id: accountId || 'unknown', name: 'Unassigned', type: 'checking', currency: state.preferences.currency, openingBalance: 0 };
}

export function accountName(state, accountId) {
  return getAccount(state, accountId).name;
}

export function accountTypeLabel(type) {
  return ACCOUNT_TYPE_LABELS[type] || 'Account';
}

export function accountOptions(state, includeId = null) {
  return state.accounts.filter(a=>!a.archived || a.id===includeId).map(account => ({ value: account.id, label: account.name+(account.archived?' (archived)':'') }));
}

export function defaultAccountId(state) {
  const preferred = state.preferences.defaultAccountId;
  if (state.accounts.some((account) => account.id === preferred && !account.archived)) return preferred;
  return state.accounts.find(a=>!a.archived)?.id || '';
}

/**
 * Running balance for one account: opening balance plus every transaction
 * recorded against it, up to and including `untilISO` if given.
 */
export function accountBalance(state, accountId, untilISO = null) {
  const account = getAccount(state, accountId);
  let balance = toMinor(account.openingBalance || 0);

  for (const tx of state.transactions) {
    if (tx.accountId !== accountId) continue;
    if (untilISO && tx.date > untilISO) continue;
    // A transaction in a different currency to its account cannot be added in.
    if (tx.currency !== account.currency) continue;
    balance += tx.type === 'income' ? toMinor(tx.amount) : -toMinor(tx.amount);
  }
  for (const transfer of state.transfers || []) {
    if (untilISO && transfer.date > untilISO) continue;
    if (transfer.fromAccountId === accountId && transfer.currency === account.currency) balance -= toMinor(transfer.amount);
    if (transfer.toAccountId === accountId && (transfer.toCurrency || transfer.currency) === account.currency) balance += toMinor(transfer.receivedAmount ?? transfer.amount);
  }
  for(const debt of state.debts||[])for(const p of debt.payments||[]){
    if(p.accountId!==accountId||debt.currency!==account.currency||(untilISO&&p.date>untilISO))continue;
    balance+=(debt.kind==='owed'?-1n:1n)*toMinor(p.principal);
  }
  return fromMinor(balance);
}

/**
 * Balances grouped by currency.
 * @returns {Map<string, {total: number, accounts: Array}>}
 */
export function balancesByCurrency(state, untilISO = null) {
  const byCurrency = new Map();

  for (const account of state.accounts) {
    const balance = accountBalance(state, account.id, untilISO);
    if (!byCurrency.has(account.currency)) {
      byCurrency.set(account.currency, { total: 0, accounts: [] });
    }
    const bucket = byCurrency.get(account.currency);
    bucket.total = fromMinor(toMinor(bucket.total)+toMinor(balance));
    bucket.accounts.push({ ...account, balance });
  }

  return byCurrency;
}

/**
 * The headline balance: the total for the user's default currency, plus a
 * flag when other currencies exist so the UI can say so out loud.
 */
export function primaryBalance(state) {
  const byCurrency = balancesByCurrency(state);
  const currency = state.preferences.currency;
  const primary = byCurrency.get(currency);

  const others = [...byCurrency.keys()].filter((code) => code !== currency);

  return {
    currency,
    total: primary ? primary.total : 0,
    accounts: primary ? primary.accounts : [],
    otherCurrencies: others,
    mixed: others.length > 0
  };
}
