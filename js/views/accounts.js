import { t } from '../i18n.js';
import { el, card, button, toast, confirmDialog } from '../ui.js';
import { ACCOUNT_TYPES, ACCOUNT_TYPE_LABELS, CURRENCY_CODES } from '../config.js';
import { accountBalance } from '../accounts.js';
import { saveAccount, deleteAccount, setAccountArchived, saveTransfer, deleteTransfer, saveCategory, deleteCategory } from '../finance.js';
import { formatMoney, todayISO } from '../utils.js';
function input(label, props) {
  const control = el('input', { className: 'finora-control', ...props, attrs: { ...props.attrs, 'aria-label': t(label) } });
  return { control, node: el('label', { className: 'finora-field' }, [el('span', { text: t(label) }), control]) };
}
function choice(label, options, selected) {
  const control = el('select', { className: 'finora-control', attrs: { 'aria-label': t(label) } }, options.map(o => el('option', { value: o.value, text: o.label })));
  control.value = selected ?? options[0]?.value ?? '';
  return { control, node: el('label', { className: 'finora-field' }, [el('span', { text: t(label) }), control]) };
}
function submitForm(fields, title, action) {
  const error = el('p', { className: 'text-sm', attrs: { role: 'alert' } });
  return el('form', { className: 'stack', on: { submit: e => {
    e.preventDefault(); const result = action();
    if (!result.ok) error.textContent = result.error; else toast('Saved.');
  } } }, [
    el('div', { className: 'finance-fields' }, fields.map(f => f.node)), error,
    el('button', { className: 'btn btn--primary', type: 'submit', text: title })
  ]);
}
function accountForm(state, account = null) {
  const name = input('Account name', { required: true, maxLength: 60, value: account?.name || '' });
  const type = choice('Type', ACCOUNT_TYPES.map(value => ({ value, label: ACCOUNT_TYPE_LABELS[value] })), account?.type);
  const currency = choice('Currency', CURRENCY_CODES.map(value => ({ value, label: value })), account?.currency || state.preferences.currency);
  const opening = input('Opening balance', { type: 'number', step: '0.01', required: true, value: String(account?.openingBalance ?? 0) });
  return submitForm([name, type, currency, opening], account ? 'Save account' : 'Create account', () =>
    saveAccount({ name: name.control.value, type: type.control.value, currency: currency.control.value,
      openingBalance: opening.control.value }, account?.id));
}
function transferForm(state, transfer = null) {
  const options = state.accounts.filter(a=>!a.archived||a.id===transfer?.fromAccountId||a.id===transfer?.toAccountId).map(a => ({ value: a.id, label: a.name + ' (' + a.currency + ')' }));
  const from = choice('From account', options, transfer?.fromAccountId);
  const to = choice('To account', options, transfer?.toAccountId || options[1]?.value);
  const value = input('Amount', { type: 'number', min: '0.01', step: '0.01', required: true, value: transfer?.amount ?? '' });
  const received = input('Amount received (different currency only)', { type:'number', min:'0.01', step:'0.01', value:transfer?.receivedAmount ?? '' });
  const date = input('Date', { type: 'date', required: true, value: transfer?.date || todayISO() });
  const notes = input('Notes', { maxLength: 500, value: transfer?.notes || '' });
  return submitForm([from,to,value,received,date,notes], 'Save transfer', () => saveTransfer({
    fromAccountId:from.control.value,toAccountId:to.control.value,amount:value.control.value,receivedAmount:received.control.value,date:date.control.value,notes:notes.control.value
  },transfer?.id));
}
function categoryForm(category=null) {
  const name = input('Category name', { required: true, maxLength: 40, value:category?.name||'' });
  const kind = choice('Kind', [{value:'expense',label:'Expense'},{value:'income',label:'Income'}],category?.kind);
  const color = choice('Colour', Array.from({length:8}, (_,i)=>({value:String(i+1),label:'Colour '+(i+1)})),category?String(category.color):'8');
  return submitForm([name,kind,color],category?'Save category':'Create category',()=>saveCategory({name:name.control.value,kind:kind.control.value,color:color.control.value},category?.id));
}
export function render({ state }) {
  const details = (title,form)=>el('details',{},[el('summary',{text:title}),form]);
  const del = (title, message, action) => button('Delete', { variant: 'secondary', small: true, onClick: async () => {
    if (!await confirmDialog({ title, message, confirmLabel:'Delete', danger:true })) return;
    const result = action(); toast(result?.ok === false ? result.error : 'Deleted.', { variant: result?.ok === false ? 'error' : 'success' });
  } });
  const accountCards = state.accounts.map(a => el('article', {className:'card finance-panel'}, [
    el('h3',{text:a.name}), el('p',{className:'text-sm text-2',text:ACCOUNT_TYPE_LABELS[a.type]+' · '+a.currency+(a.archived?' · Archived':'')}),
    el('p',{className:'stat__value num',text:formatMoney(accountBalance(state,a.id),a.currency)}),
    details('Edit account',accountForm(state,a)), button(a.archived?'Restore account':'Archive account',{variant:'secondary',onClick:()=>{const result=setAccountArchived(a.id,!a.archived);toast(result.ok?'Account updated.':result.error,{variant:result.ok?'default':'error'});}}), del('Delete account?', 'Only unused accounts can be deleted.', ()=>deleteAccount(a.id))
  ]));
  const names = new Map(state.accounts.map(a=>[a.id,a.name]));
  const transfers = [...(state.transfers || [])].sort((a,b)=>b.date.localeCompare(a.date));
  return el('div',{className:'stack'},[
    el('header',{className:'page-head'},[el('div',{className:'page-head__text'},[
      el('p',{className:'page-head__eyebrow',text:'Financial core'}),
      el('h1',{className:'page-head__title',text:t('Accounts & transfers')}),
      el('p',{className:'page-head__sub',text:'Move money between accounts without counting it as income or expense.'})
    ])]),
    el('div',{className:'grid grid--cards'},accountCards),
    card({title:t('Create account'),body:accountForm(state)}),
    card({title:t('Record a transfer'),body:transferForm(state)}),
    card({title:t('Transfer history'),body:transfers.length ? transfers.map(t=>el('div',{className:'finance-panel'},[
      el('div',{className:'finance-entry'},[
        el('div',{},[el('strong',{text:(names.get(t.fromAccountId)||'Unknown')+' → '+(names.get(t.toAccountId)||'Unknown')}),
          el('p',{className:'text-sm text-2',text:t.date+(t.notes?' · '+t.notes:'')})]),
        el('span',{className:'num',text:formatMoney(t.amount,t.currency)+(t.toCurrency&&t.toCurrency!==t.currency?' → '+formatMoney(t.receivedAmount,t.toCurrency):'')}),
        del('Delete transfer?', 'Both account balances will be recalculated.',()=>deleteTransfer(t.id))
      ]),details('Edit transfer',transferForm(state,t))
    ])):el('p',{className:'text-sm text-2',text:'No transfers yet.'})}),
    card({title:t('Custom categories'),body:[
      categoryForm(), ...state.categories.map(c=>el('div',{className:'finance-panel'},[
        el('div',{className:'finance-entry'},[el('span',{text:c.name+' · '+c.kind}),del('Delete category?', 'Categories linked to records cannot be deleted.',()=>deleteCategory(c.id))]),
        details('Edit category',categoryForm(c))
      ]))
    ]})
  ]);
}
