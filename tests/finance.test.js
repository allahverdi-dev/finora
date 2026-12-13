import { describe,test,expect } from './harness.js';
import { createEmptyState, normalizeState } from '../js/schema.js';
import { replaceState,getState } from '../js/store.js';
import { addTransfer, saveTransfer, validateTransfer, deleteTransfer, forecast, saveAccount, deleteAccount, addCategory, loanSchedule, emergencyFund, saveDebt, netWorthByCurrency, setAccountArchived, recordDebtPayment, reverseDebtPayment } from '../js/finance.js';
import { rolloverBudgets } from '../js/budgets.js';
import { accountBalance } from '../js/accounts.js';
import { totalsFor } from '../js/transactions.js';
import { buildBackup, readBackup } from '../js/import-export.js';
function state() {
  const s=createEmptyState();
  return { ...s, accounts:[{id:'a',name:'Wallet',currency:'AZN',type:'cash',openingBalance:500},
    {id:'b',name:'Card',currency:'AZN',type:'card',openingBalance:0}],
    preferences:{...s.preferences,currency:'AZN',defaultAccountId:'a',onboarded:true} };
}
describe('financial core upgrade',()=>{
  test('transfer changes account balances without becoming income or expense',()=>{
    replaceState(state());
    const result=addTransfer({fromAccountId:'a',toAccountId:'b',amount:100,date:'2026-01-01'});
    expect(result.ok).toBe(true);
    expect(accountBalance(getState(),'a')).toBe(400);
    expect(accountBalance(getState(),'b')).toBe(100);
    expect(getState().transactions).toHaveLength(0);
    expect(totalsFor(getState().transactions,'AZN').net).toBe(0);
    saveTransfer({fromAccountId:'a',toAccountId:'b',amount:200,date:'2026-01-01'},result.value.id);
    expect(accountBalance(getState(),'b')).toBe(200);
    deleteTransfer(result.value.id);
    expect(accountBalance(getState(),'a')).toBe(500);
  });
  test('same-account and FX transfers without a received amount are rejected',()=>{
    const s=state();
    expect(validateTransfer({fromAccountId:'a',toAccountId:'a',amount:10,date:'2026-01-01'},s).ok).toBe(false);
    s.accounts[1].currency='USD';
    expect(validateTransfer({fromAccountId:'a',toAccountId:'b',amount:10,date:'2026-01-01'},s).ok).toBe(false);
  });
  test('transfers survive backup round trip',()=>{
    replaceState(state());addTransfer({fromAccountId:'a',toAccountId:'b',amount:20,date:'2026-01-01'});
    const result=readBackup(JSON.stringify(buildBackup(getState())));
    expect(result.ok).toBe(true);expect(result.state.transfers).toHaveLength(1);
    expect(accountBalance(result.state,'b')).toBe(20);
  });
  test('legacy schema gains an empty transfer collection',()=>{
    const s=state();delete s.transfers;s.schemaVersion=3;
    expect(normalizeState(s).state.transfers).toEqual([]);
  });
  test('accounts in use cannot be deleted',()=>{
    replaceState(state());addTransfer({fromAccountId:'a',toAccountId:'b',amount:20,date:'2026-01-01'});
    expect(deleteAccount('b').ok).toBe(false);
    expect(saveAccount({name:'Card',type:'card',currency:'USD',openingBalance:0},'b').ok).toBe(false);
  });
  test('custom category is saved',()=>{
    replaceState(state());const result=addCategory({name:'Travel test',kind:'expense',color:3});
    expect(result.ok).toBe(true);expect(getState().categories.some(c=>c.id===result.value.id)).toBe(true);
  });
  test('forecast uses explicit scenario assumptions',()=>{
    const result=forecast(state(),{currency:'AZN',from:'2026-01-01',days:60,extraMonthly:-50});
    expect(result.opening).toBe(500);expect(result.closing).toBe(400);expect(result.rows).toHaveLength(2);
  });
});

describe('planning calculations',()=>{
  test('zero-interest schedule reconciles principal to cents',()=>{
    const result=loanSchedule(100,0,3);
    expect(result.totalPaid).toBe(100);expect(result.totalInterest).toBe(0);
    expect(result.rows[2].remaining).toBe(0);
  });
  test('fixed-interest schedule fully repays the principal',()=>{
    const result=loanSchedule(1000,12,12);
    expect(result.rows[result.rows.length-1].remaining).toBe(0);
    expect(result.totalPaid-result.totalInterest).toBeCloseTo(1000);
  });
  test('emergency fund uses chosen target and existing savings',()=>{
    expect(emergencyFund(300,3,200)).toEqual({target:900,remaining:700,monthsCovered:200/300});
  });
  test('rollover creates a limit plus unused amount exactly once',()=>{
    const s=state();s.budgets=[{id:'old',categoryId:'cat-rent',month:'2026-01',limit:100}];
    replaceState(s);
    expect(rolloverBudgets('2026-01','2026-02')).toBe(1);
    expect(getState().budgets.find(b=>b.month==='2026-02').limit).toBe(200);
    expect(rolloverBudgets('2026-01','2026-02')).toBe(0);
  });
});

describe('FX and debt records',()=>{
  test('actual received amount changes the destination balance without invented rates',()=>{
    const s=state();s.accounts[1].currency='USD';replaceState(s);
    expect(addTransfer({fromAccountId:'a',toAccountId:'b',amount:170,receivedAmount:100,date:'2026-01-01'}).ok).toBe(true);
    expect(accountBalance(getState(),'a')).toBe(330);expect(accountBalance(getState(),'b')).toBe(100);
    expect(readBackup(JSON.stringify(buildBackup(getState()))).state.transfers[0].receivedAmount).toBe(100);
  });
  test('net worth subtracts outstanding debt and preserves currency buckets',()=>{
    replaceState(state());
    expect(saveDebt({title:'Loan',kind:'owed',currency:'AZN',original:200,remaining:100}).ok).toBe(true);
    expect(saveDebt({title:'Receivable',kind:'receivable',currency:'AZN',original:50,remaining:50}).ok).toBe(true);
    expect(netWorthByCurrency(getState(),'2026-01-01').find(r=>r.currency==='AZN').net).toBe(450);
    expect(readBackup(JSON.stringify(buildBackup(getState()))).state.debts).toHaveLength(2);
  });
});

describe('localization',()=>{
  test('language survives normalization and unknown language falls back',()=>{
    const s=state();s.preferences.language='az';expect(normalizeState(s).state.preferences.language).toBe('az');
    s.preferences.language='unknown';expect(normalizeState(s).state.preferences.language).toBe('en');
  });
});

describe('archival and minor-unit aggregation',()=>{
  test('archive preserves historical balances and switches default account',()=>{
    replaceState(state());addTransfer({fromAccountId:'a',toAccountId:'b',amount:20,date:'2026-01-01'});
    expect(setAccountArchived('a',true).ok).toBe(true);
    expect(getState().preferences.defaultAccountId).toBe('b');
    expect(accountBalance(getState(),'a')).toBe(480);
    expect(setAccountArchived('b',true).ok).toBe(false);
    expect(readBackup(JSON.stringify(buildBackup(getState()))).state.accounts[0].archived).toBe(true);
  });
  test('minor-unit totals reconcile repeated fractional amounts',()=>{
    const tx=Array.from({length:10000},()=>({currency:'AZN',type:'expense',amount:0.01}));
    expect(totalsFor(tx,'AZN').expenses).toBe(100);
  });
});

describe('debt payments',()=>{
  test('principal changes cash and debt; only interest changes expense totals',()=>{
    replaceState(state());const d=saveDebt({title:'Loan',kind:'owed',currency:'AZN',original:200,remaining:200}).value;
    const p=recordDebtPayment(d.id,{accountId:'a',principal:50,interest:5,date:'2026-01-01'});
    expect(p.ok).toBe(true);expect(accountBalance(getState(),'a')).toBe(445);
    expect(getState().debts[0].remaining).toBe(150);
    expect(totalsFor(getState().transactions,'AZN').expenses).toBe(5);
    expect(netWorthByCurrency(getState(),'2026-01-01').find(r=>r.currency==='AZN').net).toBe(295);
    const restored=readBackup(JSON.stringify(buildBackup(getState()))).state;
    expect(restored.debts[0].payments).toHaveLength(1);expect(accountBalance(restored,'a')).toBe(445);
    expect(reverseDebtPayment(d.id,p.value.id).ok).toBe(true);expect(accountBalance(getState(),'a')).toBe(500);expect(getState().debts[0].remaining).toBe(200);
  });
});
