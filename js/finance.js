import { commit, getState } from './store.js';
import { ACCOUNT_TYPES, CURRENCIES } from './config.js';
import { uid, roundMoney, isValidISODate, todayISO, addDays } from './utils.js';
import { balancesByCurrency } from './accounts.js';
import { upcomingPayments } from './recurring.js';
import { categoryInUse } from './categories.js';

const MAX = 1e12;
function amount(value, signed = false) {
  if (value === '' || value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || Math.abs(n) > MAX) return null;
  const rounded = roundMoney(n);
  return signed || rounded > 0 ? rounded : null;
}
function label(value, max) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '';
}
export function validateTransfer(input, state) {
  const from = state.accounts.find(a => a.id === input.fromAccountId);
  const to = state.accounts.find(a => a.id === input.toAccountId);
  const value = amount(input.amount);
  if (!from || !to || from.id === to.id) return { ok: false, error: 'Choose two different accounts.' };
  const received = from.currency === to.currency ? value : amount(input.receivedAmount);
  if (received === null) return { ok:false,error:'Enter the actual amount received in the destination currency.' };
  if (value === null || !isValidISODate(input.date)) return { ok: false, error: 'Enter a positive amount and valid date.' };
  return { ok: true, value: { fromAccountId: from.id, toAccountId: to.id, currency: from.currency,
    amount: value, receivedAmount: received, toCurrency: to.currency, date: input.date, notes: label(input.notes, 500) } };
}
export function saveTransfer(input, id = null) {
  const state = getState();
  const result = validateTransfer(input, state);
  if (!result.ok) return result;
  const old = (state.transfers || []).find(t => t.id === id);
  for(const key of ['fromAccountId','toAccountId'])if(state.accounts.find(a=>a.id===input[key])?.archived && old?.[key]!==input[key])return {ok:false,error:'Choose an active account.'};
  if (id && !old) return { ok: false, error: 'Transfer not found.' };
  const value = { ...result.value, id: old?.id || uid('trf'), createdAt: old?.createdAt || new Date().toISOString() };
  commit(s => ({ ...s, transfers: old ? s.transfers.map(t => t.id === id ? value : t) : [...(s.transfers || []), value] }));
  return { ok: true, value };
}
export const addTransfer = input => saveTransfer(input);
export function deleteTransfer(id) {
  commit(state => ({ ...state, transfers: (state.transfers || []).filter(t => t.id !== id) }));
  return { ok: true };
}
export function accountInUse(state, id) {
  return state.transactions.some(t => t.accountId === id)
    || state.recurringItems.some(t => t.accountId === id)
    || (state.transfers || []).some(t => t.fromAccountId === id || t.toAccountId === id)
    || (state.debts || []).some(d=>(d.payments||[]).some(p=>p.accountId===id));
}
export function saveAccount(input, id = null) {
  const state = getState();
  const previous = state.accounts.find(a => a.id === id);
  const name = label(input.name, 60);
  const openingBalance = amount(input.openingBalance, true);
  if (!name || !ACCOUNT_TYPES.includes(input.type) || !Object.hasOwn(CURRENCIES, input.currency) || openingBalance === null)
    return { ok: false, error: 'Enter a valid account name, type, currency and opening balance.' };
  if (id && !previous) return { ok: false, error: 'Account no longer exists.' };
  if (previous && previous.currency !== input.currency && accountInUse(state, id))
    return { ok: false, error: 'Currency cannot change after an account has activity.' };
  const value = { id: previous?.id || uid('acc'), name, type: input.type, currency: input.currency, openingBalance, archived:previous?.archived||false };
  commit(s => ({ ...s, accounts: previous ? s.accounts.map(a => a.id === id ? value : a) : [...s.accounts, value] }));
  return { ok: true, value };
}
export function setAccountArchived(id, archived) {
  const state=getState(),account=state.accounts.find(a=>a.id===id);
  if(!account)return {ok:false,error:'Account not found.'};
  if(archived && !state.accounts.some(a=>a.id!==id&&!a.archived))return {ok:false,error:'Keep at least one active account.'};
  if(archived && state.recurringItems.some(r=>r.accountId===id&&r.active))return {ok:false,error:'Pause or reassign recurring payments before archiving.'};
  commit(s=>({...s,accounts:s.accounts.map(a=>a.id===id?{...a,archived:Boolean(archived)}:a),
    preferences:{...s.preferences,defaultAccountId:archived&&s.preferences.defaultAccountId===id?s.accounts.find(a=>a.id!==id&&!a.archived).id:s.preferences.defaultAccountId}}));
  return {ok:true};
}
export function deleteAccount(id) {
  const state = getState();
  if (state.accounts.length <= 1 || accountInUse(state, id) || !state.accounts.some(a=>a.id!==id&&!a.archived))
    return { ok: false, error: 'Keep at least one account. Accounts with activity cannot be deleted.' };
  const accounts = state.accounts.filter(a => a.id !== id);
  commit(s => ({ ...s, accounts, preferences: { ...s.preferences,
    defaultAccountId: s.preferences.defaultAccountId === id ? accounts.find(a=>!a.archived).id : s.preferences.defaultAccountId } }));
  return { ok: true };
}
export function saveCategory(input, id = null) {
  const name = label(input.name, 40);
  if (!name || !['income', 'expense'].includes(input.kind)) return { ok: false, error: 'Enter a category name and type.' };
  const state = getState(), old = state.categories.find(c => c.id === id);
  if (id && !old) return { ok: false, error: 'Category not found.' };
  if (old && old.kind !== input.kind && categoryInUse(state,id)) return { ok:false,error:'Cannot change the type of a category in use.' };
  if (state.categories.some(c => c.id !== id && c.kind === input.kind && c.name.toLowerCase() === name.toLowerCase()))
    return { ok: false, error: 'This category already exists.' };
  const color = Math.min(8, Math.max(1, Math.trunc(Number(input.color)) || 8));
  const value = { id: old?.id || uid('cat'), name, kind: input.kind, color, icon: old?.icon || 'dots' };
  commit(s => ({ ...s, categories: old ? s.categories.map(c=>c.id===id?value:c) : [...s.categories, value] }));
  return { ok: true, value };
}
export const addCategory = input => saveCategory(input);
export function deleteCategory(id) {
  const state = getState();
  const category = state.categories.find(c => c.id === id);
  if (!category || categoryInUse(state, id) || state.categories.filter(c => c.kind === category.kind).length <= 1)
    return { ok: false, error: 'Keep one category of each type. Categories in use cannot be deleted.' };
  commit(s => ({ ...s, categories: s.categories.filter(c => c.id !== id) }));
  return { ok: true };
}
export function forecast(state, { currency = state.preferences.currency, from = todayISO(), days = 90, extraMonthly = 0 } = {}) {
  const horizon = Math.min(366, Math.max(1, Math.trunc(days) || 90));
  const end = addDays(from, horizon);
  const opening = balancesByCurrency(state, from).get(currency)?.total || 0;
  const future = upcomingPayments(state, horizon, from).filter(row => !row.paid && row.item.currency === currency);
  const posted = state.transactions.filter(t => t.currency === currency && t.date > from && t.date <= end &&
    state.accounts.some(a => a.id === t.accountId && a.currency === currency));
  const fx = (state.transfers || []).filter(t=>t.date>from&&t.date<=end&&t.currency!==(t.toCurrency||t.currency));
  const events = [...fx.flatMap(t=>[...(t.currency===currency?[{date:t.date,title:'Currency transfer out',amount:-t.amount,source:'Recorded'}]:[]),...((t.toCurrency||t.currency)===currency?[{date:t.date,title:'Currency transfer in',amount:t.receivedAmount,source:'Recorded'}]:[])]), ...future.map(row => ({ date: row.date, title: row.item.title,
    amount: row.item.type === 'income' ? row.item.amount : -row.item.amount, source: 'Scheduled' })),
    ...posted.map(t => ({ date: t.date, title: t.title, amount: t.type === 'income' ? t.amount : -t.amount, source: 'Recorded' }))];
  const adjustment = Number.isFinite(extraMonthly) ? roundMoney(extraMonthly) : 0;
  if (adjustment) for (let day = 30; day <= horizon; day += 30)
    events.push({ date: addDays(from, day), title: 'Scenario adjustment', amount: adjustment, source: 'Scenario' });
  events.sort((a,b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
  let balance = opening;
  let lowest = opening;
  const rows = events.map(event => {
    balance = roundMoney(balance + event.amount);
    lowest = Math.min(lowest, balance);
    return { ...event, balance };
  });
  return { opening, closing: balance, lowest, currency, from, end, rows };
}

/** Fixed-rate amortization estimate, in cents; excludes fees and insurance. */
export function loanSchedule(principal, annualRate, months) {
  if (!Number.isFinite(principal) || principal <= 0 || principal > 1e9 ||
      !Number.isFinite(annualRate) || annualRate < 0 || annualRate > 100 ||
      !Number.isInteger(months) || months < 1 || months > 600) return null;
  const start = Math.round(principal * 100);
  if (start < 1) return null;
  const rate = annualRate / 1200;
  const payment = Math.max(1, Math.round(rate ? start * rate / -Math.expm1(-months * Math.log1p(rate)) : start / months));
  let remaining = start, totalInterest = 0, totalPaid = 0;
  const rows = [];
  for (let month = 1; month <= months && remaining > 0; month++) {
    const interest = Math.round(remaining * rate);
    const paid = month === months ? remaining + interest : Math.min(remaining + interest, Math.max(interest + 1, payment));
    const principalPaid = paid - interest;
    remaining -= principalPaid;
    totalInterest += interest; totalPaid += paid;
    rows.push({ month, payment: paid/100, principal: principalPaid/100, interest: interest/100, remaining: remaining/100 });
  }
  return { monthlyPayment: rows[0].payment, totalInterest: totalInterest/100, totalPaid: totalPaid/100, rows };
}
export function emergencyFund(monthlyExpenses, months, saved) {
  if (![monthlyExpenses,months,saved].every(Number.isFinite) || monthlyExpenses < 0 || monthlyExpenses > 1e9 ||
      !Number.isInteger(months) || months < 1 || months > 24 || saved < 0 || saved > 1e12) return null;
  const target = roundMoney(monthlyExpenses * months);
  return { target, remaining: Math.max(0, roundMoney(target - saved)), monthsCovered: monthlyExpenses > 0 ? saved/monthlyExpenses : null };
}

/** Debt records are separate from the cash ledger. Do not duplicate a card balance here. */
export function saveDebt(input,id=null) {
  const state=getState(),old=(state.debts||[]).find(d=>d.id===id);
  const title=label(input.title,120),original=amount(input.original),remaining=amount(input.remaining,true);
  if(!title||!['owed','receivable'].includes(input.kind)||!Object.hasOwn(CURRENCIES,input.currency)||original===null||remaining===null||remaining<0||remaining>original|| (input.dueDate&&!isValidISODate(input.dueDate))) return {ok:false,error:'Enter valid debt details; outstanding balance must be between zero and original amount.'};
  if(id&&!old)return {ok:false,error:'Debt not found.'};
  if(old?.payments?.length&&(old.kind!==input.kind||old.currency!==input.currency||old.original!==original||old.remaining!==remaining))return {ok:false,error:'Reverse recorded payments before changing principal, currency or direction.'};
  const value={id:old?.id||uid('debt'),title,kind:input.kind,currency:input.currency,original,remaining,payments:old?.payments||[],dueDate:input.dueDate||null,notes:label(input.notes,500),createdAt:old?.createdAt||new Date().toISOString()};
  commit(s=>({...s,debts:old?s.debts.map(d=>d.id===id?value:d):[...(s.debts||[]),value]}));
  return {ok:true,value};
}
export function deleteDebt(id){if(getState().debts?.find(d=>d.id===id)?.payments?.length)return {ok:false,error:'Reverse recorded payments before deleting this debt.'};commit(s=>({...s,debts:(s.debts||[]).filter(d=>d.id!==id)}));return {ok:true};}
export function netWorthByCurrency(state,until=todayISO()){
  const buckets=new Map();
  const get=c=>{if(!buckets.has(c))buckets.set(c,{currency:c,accountBalance:0,owed:0,receivable:0,net:0});return buckets.get(c)};
  for(const [currency,b] of balancesByCurrency(state,until))get(currency).accountBalance=b.total;
  for(const d of state.debts||[]){const row=get(d.currency);row[d.kind]=roundMoney(row[d.kind]+d.remaining);}
  for(const row of buckets.values())row.net=roundMoney(row.accountBalance+row.receivable-row.owed);
  return [...buckets.values()];
}

/** Atomic repayment: principal affects the cash account, interest is a normal
 * income/expense transaction. Existing balances must not already include it. */
export function recordDebtPayment(id,input){
  const state=getState(),debt=(state.debts||[]).find(d=>d.id===id);
  const account=state.accounts.find(a=>a.id===input.accountId);
  const principal=amount(input.principal,true),interest=amount(input.interest,true);
  if(!debt||!account||account.archived||account.currency!==debt.currency||principal===null||interest===null||
    principal<0||interest<0||principal>debt.remaining||(principal===0&&interest===0)||
    !isValidISODate(input.date)||input.date>todayISO())return {ok:false,error:'Choose a matching active account, valid past/today date, and principal within the outstanding balance.'};
  const kind=debt.kind==='owed'?'expense':'income';
  const category=state.categories.find(c=>c.id===(kind==='expense'?'cat-other':'cat-other-income')&&c.kind===kind)||state.categories.find(c=>c.kind===kind);
  if(interest>0&&!category)return {ok:false,error:'Create a matching interest category first.'};
  const now=new Date().toISOString();
  const tx=interest>0?{id:uid('tx'),type:kind,title:('Interest: '+debt.title).slice(0,120),amount:interest,currency:debt.currency,
    accountId:account.id,categoryId:category.id,date:input.date,notes:'Linked debt repayment',recurringId:null,createdAt:now,updatedAt:now}:null;
  const payment={id:uid('dp'),accountId:account.id,principal,interest,date:input.date,interestTransactionId:tx?.id||null,createdAt:now};
  commit(s=>({...s,debts:s.debts.map(d=>d.id===id?{...d,remaining:roundMoney(d.remaining-principal),payments:[...(d.payments||[]),payment]}:d),
    transactions:tx?[tx,...s.transactions]:s.transactions}));
  return {ok:true,value:payment};
}
export function reverseDebtPayment(debtId,paymentId){
  const state=getState(),debt=(state.debts||[]).find(d=>d.id===debtId);
  const payment=debt?.payments?.find(p=>p.id===paymentId);
  if(!payment||roundMoney(debt.remaining+payment.principal)>debt.original)return {ok:false,error:'Payment cannot be reversed.'};
  commit(s=>({...s,debts:s.debts.map(d=>d.id===debtId?{...d,remaining:roundMoney(d.remaining+payment.principal),payments:d.payments.filter(p=>p.id!==paymentId)}:d),
    transactions:s.transactions.filter(t=>t.id!==payment.interestTransactionId)}));
  return {ok:true};
}
