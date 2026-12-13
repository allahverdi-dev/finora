import { describe,test,expect } from './harness.js';
import { createEmptyState, normalizeState } from '../js/schema.js';
import { replaceState,getState } from '../js/store.js';
import { addTransfer, saveTransfer, validateTransfer, deleteTransfer, forecast, saveAccount, deleteAccount, addCategory } from '../js/finance.js';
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
  test('same-account and different-currency transfers are rejected',()=>{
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
