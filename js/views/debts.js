import { t } from '../i18n.js';
import {el,card,button,toast,confirmDialog} from '../ui.js';
import {saveDebt,deleteDebt,netWorthByCurrency} from '../finance.js';
import {CURRENCY_CODES} from '../config.js';
import {formatMoney} from '../utils.js';
function debtForm(state,debt=null){
  function field(title,tag,props,options=[]){
    const control=el(tag,{className:'finora-control',...props},options.map(o=>el('option',{value:o.value,text:o.label})));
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
export function render({state}){
  const rows=netWorthByCurrency(state);
  return el('div',{className:'stack'},[
    el('header',{className:'page-head'},[el('div',{className:'page-head__text'},[el('h1',{className:'page-head__title',text:t('Debts & net worth')}),el('p',{className:'page-head__sub',text:'Track outstanding principal separately from cash transactions. Update balances after repayment; no cash movement is created automatically.'})])]),
    card({title:t('Net worth by currency'),body:[el('p',{className:'text-sm text-2',text:'Account balances plus receivables minus debts. Do not add a debt already represented as a negative account balance; no exchange rates are assumed.'}),...rows.map(r=>el('div',{className:'finance-entry'},[el('strong',{text:r.currency}),el('span',{text:'Accounts '+formatMoney(r.accountBalance,r.currency)}),el('span',{text:'Owed '+formatMoney(r.owed,r.currency)}),el('span',{text:'Receivable '+formatMoney(r.receivable,r.currency)}),el('strong',{text:'Net '+formatMoney(r.net,r.currency)})]))]}),
    card({title:'Add debt or receivable',body:debtForm(state)}),
    card({title:'Outstanding records',body:(state.debts||[]).length?(state.debts||[]).map(d=>el('div',{className:'finance-panel'},[
      el('div',{className:'finance-entry'},[el('strong',{text:d.title}),el('span',{text:(d.kind==='owed'?'I owe ':'Owed to me ')+formatMoney(d.remaining,d.currency)}),el('span',{text:d.dueDate||'No due date'}),
      button('Delete',{variant:'secondary',onClick:async()=>{if(await confirmDialog({title:'Delete debt record?',message:'This removes only the debt record, not cash transactions.',confirmLabel:'Delete',danger:true})){deleteDebt(d.id);toast('Debt deleted.');}}})]),
      el('details',{},[el('summary',{text:'Edit record / update remaining principal'}),debtForm(state,d)])
    ])):el('p',{text:'No debts recorded.'})})
  ]);
}
