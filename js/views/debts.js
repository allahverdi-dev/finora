import { t } from '../i18n.js';
import {el,card,button,toast,confirmDialog} from '../ui.js';
import {saveDebt,deleteDebt,netWorthByCurrency,recordDebtPayment,reverseDebtPayment} from '../finance.js';
import {CURRENCY_CODES} from '../config.js';
import {formatMoney,todayISO} from '../utils.js';
function debtForm(state,debt=null){
  function field(title,tag,props,options=[]){
    const control=el(tag,{className:'finora-control',...props,attrs:{...props.attrs,'aria-label':title}},options.map(o=>el('option',{value:o.value,text:o.label})));
    if(props.value!=null)control.value=props.value;
    return {control,node:el('label',{className:'finora-field'},[el('span',{text:title}),control])};
  }
  const title=field('Name','input',{value:debt?.title||'',required:true,maxLength:120});
  const kind=field('Direction','select',{value:debt?.kind||'owed'},[{value:'owed',label:'I owe'},{value:'receivable',label:'Owed to me'}]);
  const currency=field('Currency','select',{value:debt?.currency||state.preferences.currency},CURRENCY_CODES.map(c=>({value:c,label:c})));
  const original=field('Original principal','input',{type:'number',min:'0.01',step:'0.01',required:true,value:debt?.original??''});
  const remaining=field('Outstanding principal','input',{type:'number',min:'0',step:'0.01',required:true,value:debt?.remaining??''});
  const due=field('Due date (optional)','input',{type:'date',value:debt?.dueDate||''});
  const notes=field('Notes','input',{value:debt?.notes||'',maxLength:500});
  const error=el('p',{attrs:{role:'alert'}});
  return el('form',{className:'stack',on:{submit:e=>{e.preventDefault();const result=saveDebt({title:title.control.value,kind:kind.control.value,currency:currency.control.value,original:original.control.value,remaining:remaining.control.value,dueDate:due.control.value,notes:notes.control.value},debt?.id);if(!result.ok)error.textContent=result.error;else toast('Debt saved.');}}},[
    el('div',{className:'finance-fields'},[title,kind,currency,original,remaining,due,notes].map(f=>f.node)),error,el('button',{className:'btn btn--primary',type:'submit',text:debt?'Update balance':'Add debt'})
  ]);
}
function paymentForm(state,debt){
  const accounts=state.accounts.filter(a=>!a.archived&&a.currency===debt.currency);
  if(!accounts.length)return el('p',{text:'Create an active account in '+debt.currency+' to record payments.'});
  const account=el('select',{className:'finora-control'},accounts.map(a=>el('option',{value:a.id,text:a.name})));
  const principal=el('input',{className:'finora-control',type:'number',min:'0',max:String(debt.remaining),step:'0.01',required:true,value:String(debt.remaining)});
  const interest=el('input',{className:'finora-control',type:'number',min:'0',step:'0.01',required:true,value:'0'});
  const date=el('input',{className:'finora-control',type:'date',max:todayISO(),required:true,value:todayISO()});
  const field=(name,node)=>{node.setAttribute('aria-label',name);return el('label',{className:'finora-field'},[el('span',{text:name}),node]);};
  const error=el('p',{attrs:{role:'alert'}});
  return el('form',{className:'stack',on:{submit:e=>{e.preventDefault();const result=recordDebtPayment(debt.id,{accountId:account.value,principal:principal.value,interest:interest.value,date:date.value});if(result.ok)toast('Payment recorded.');else error.textContent=result.error;}}},[
    el('p',{className:'text-sm text-2',text:'Records real cash movement and reduces outstanding principal. Do not duplicate a payment already entered in transactions. Only interest counts as income or expense.'}),
    el('div',{className:'finance-fields'},[field('Cash account',account),field('Principal paid',principal),field('Interest paid',interest),field('Payment date',date)]),error,
    el('button',{className:'btn btn--primary',type:'submit',text:'Record payment'})
  ]);
}
export function render({state}){
  const rows=netWorthByCurrency(state);
  return el('div',{className:'stack'},[
    el('header',{className:'page-head'},[el('div',{className:'page-head__text'},[el('h1',{className:'page-head__title',text:t('Debts & net worth')}),el('p',{className:'page-head__sub',text:'Track outstanding principal, record real payments and keep principal separate from interest expenses or income.'})])]),
    card({title:t('Net worth by currency'),body:[el('p',{className:'text-sm text-2',text:'Account balances plus receivables minus debts. Do not add a debt already represented as a negative account balance; no exchange rates are assumed.'}),...rows.map(r=>el('div',{className:'finance-entry'},[el('strong',{text:r.currency}),el('span',{text:'Accounts '+formatMoney(r.accountBalance,r.currency)}),el('span',{text:'Owed '+formatMoney(r.owed,r.currency)}),el('span',{text:'Receivable '+formatMoney(r.receivable,r.currency)}),el('strong',{text:'Net '+formatMoney(r.net,r.currency)})]))]}),
    card({title:'Add debt or receivable',body:debtForm(state)}),
    card({title:'Outstanding records',body:(state.debts||[]).length?(state.debts||[]).map(d=>el('div',{className:'finance-panel'},[
      el('div',{className:'finance-entry'},[el('strong',{text:d.title}),el('span',{text:(d.kind==='owed'?'I owe ':'Owed to me ')+formatMoney(d.remaining,d.currency)}),el('span',{text:d.dueDate||'No due date'}),
      button('Delete',{variant:'secondary',onClick:async()=>{if(await confirmDialog({title:'Delete debt record?',message:'This removes only the debt record, not cash transactions.',confirmLabel:'Delete',danger:true})){const result=deleteDebt(d.id);toast(result.ok?'Debt deleted.':result.error,{variant:result.ok?'default':'error'});}}})]),
      el('details',{},[el('summary',{text:'Edit record / update remaining principal'}),debtForm(state,d)]),
      el('details',{},[el('summary',{text:'Record repayment or collection'}),paymentForm(state,d)]),
      ...(d.payments||[]).map(p=>el('div',{className:'finance-entry'},[el('span',{text:p.date}),el('span',{text:'Principal '+formatMoney(p.principal,d.currency)+' · Interest '+formatMoney(p.interest,d.currency)}),button('Reverse payment',{variant:'secondary',onClick:async()=>{if(await confirmDialog({title:'Reverse payment?',message:'This restores outstanding principal and reverses the recorded cash and interest entries.',confirmLabel:'Reverse',danger:true})){const result=reverseDebtPayment(d.id,p.id);toast(result.ok?'Payment reversed.':result.error,{variant:result.ok?'default':'error'});}}})]))
    ])):el('p',{text:'No debts recorded.'})})
  ]);
}
