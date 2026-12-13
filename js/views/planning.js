import { t } from '../i18n.js';
import { el, card, clear, append } from '../ui.js';
import { forecast, loanSchedule, emergencyFund } from '../finance.js';
import { formatMoney, todayISO } from '../utils.js';
function calculatorField(label, value, props = {}) {
  const control=el('input',{className:'finora-control',type:'number',value:String(value),...props});
  return {control,node:el('label',{className:'finora-field'},[el('span',{text:label}),control])};
}
function loanPanel(currency) {
  const principal=calculatorField('Loan principal ('+currency+')',1000,{min:'0.01',max:'1000000000',step:'0.01'});
  const annual=calculatorField('Annual nominal interest (%)',12,{min:'0',max:'100',step:'0.01'});
  const months=calculatorField('Term (months)',12,{min:'1',max:'600',step:'1'});
  const out=el('div',{className:'stack',attrs:{'aria-live':'polite'}});
  const update=()=>{
    clear(out);
    const result=loanSchedule(Number(principal.control.value),Number(annual.control.value),Number(months.control.value));
    if(!result||[principal,annual,months].some(x=>x.control.value==='')){
      append(out,el('p',{text:'Enter a positive principal, annual interest from 0–100%, and 1–600 whole months.'}));return;
    }
    append(out,[
      el('p',{className:'stat__value num',text:formatMoney(result.monthlyPayment,currency)+' / month'}),
      el('p',{text:'Total interest: '+formatMoney(result.totalInterest,currency)+' · Total paid: '+formatMoney(result.totalPaid,currency)}),
      el('details',{},[el('summary',{text:'Repayment schedule ('+result.rows.length+' payments)'}),
        ...result.rows.map(r=>el('div',{className:'finance-entry'},[
          el('strong',{text:'Month '+r.month}),
          el('span',{text:'Payment '+formatMoney(r.payment,currency)}),
          el('span',{text:'Principal '+formatMoney(r.principal,currency)}),
          el('span',{text:'Interest '+formatMoney(r.interest,currency)}),
          el('span',{text:'Remaining '+formatMoney(r.remaining,currency)})
        ]))])
    ]);
  };
  [principal,annual,months].forEach(f=>f.control.addEventListener('input',update));update();
  return card({title:t('Loan calculator'),body:[el('div',{className:'finance-fields'},[principal.node,annual.node,months.node]),
    el('p',{className:'text-sm text-2',text:'Estimate for fixed-rate monthly repayments; excludes fees, insurance and lender-specific rounding. Does not create a debt or transaction.'}),out]});
}
function emergencyPanel(currency) {
  const expenses=calculatorField('Essential monthly expenses ('+currency+')',300,{min:'0',step:'0.01'});
  const months=calculatorField('Months of expenses',3,{min:'1',max:'24',step:'1'});
  const saved=calculatorField('Already saved ('+currency+')',0,{min:'0',step:'0.01'});
  const out=el('div',{className:'stack',attrs:{'aria-live':'polite'}});
  const update=()=>{
    clear(out);const result=emergencyFund(Number(expenses.control.value),Number(months.control.value),Number(saved.control.value));
    if(!result||[expenses,months,saved].some(x=>x.control.value==='')){append(out,el('p',{text:'Enter valid expenses, savings and 1–24 months.'}));return;}
    append(out,[el('p',{className:'stat__value num',text:'Target: '+formatMoney(result.target,currency)}),
      el('p',{text:'Still needed: '+formatMoney(result.remaining,currency)}),
      el('p',{text:result.monthsCovered===null?'Months covered: not applicable':'Months covered: '+result.monthsCovered.toFixed(1)})]);
  };
  [expenses,months,saved].forEach(f=>f.control.addEventListener('input',update));update();
  return card({title:t('Emergency fund planner'),body:[el('div',{className:'finance-fields'},[expenses.node,months.node,saved.node]),out]});
}
export function render({ state }) {
  const currency = state.preferences.currency;
  const horizon = el('select',{className:'finora-control'},[30,90,180,365].map(n=>el('option',{value:String(n),text:n+' days'})));
  horizon.value='90';
  const adjustment = el('input',{className:'finora-control',type:'number',step:'0.01',value:'0'});
  const output = el('div',{className:'stack',attrs:{'aria-live':'polite'}});
  function update() {
    const scenario = Number(adjustment.value || 0);
    if (!Number.isFinite(scenario) || Math.abs(scenario)>1e12) return;
    const data = forecast(state,{currency,from:todayISO(),days:Number(horizon.value),extraMonthly:scenario});
    const stat = (label,value)=>el('article',{className:'stat'},[
      el('p',{className:'stat__label',text:label}), el('p',{className:'stat__value num',text:formatMoney(value,currency)})
    ]);
    clear(output);
    append(output,[
      el('div',{className:'grid grid--kpi'},[stat('Starting balance',data.opening),stat('Projected balance',data.closing),stat('Lowest projected balance',data.lowest)]),
      card({title:t('Financial calendar'),body:data.rows.length?data.rows.map(row=>el('div',{className:'finance-entry'},[
        el('div',{},[el('strong',{text:row.title}),el('p',{className:'text-sm text-2',text:row.date+' · '+row.source})]),
        el('span',{className:'num',text:formatMoney(row.amount,currency,{signed:true})}),
        el('span',{className:'num',text:'Balance: '+formatMoney(row.balance,currency)})
      ])):el('p',{className:'text-sm text-2',text:'No recorded future transactions or scheduled payments in this period.'})})
    ]);
  }
  horizon.addEventListener('change',update); adjustment.addEventListener('input',update);update();
  return el('div',{className:'stack'},[
    el('header',{className:'page-head'},[el('div',{className:'page-head__text'},[
      el('p',{className:'page-head__eyebrow',text:'Smart planning'}),
      el('h1',{className:'page-head__title',text:t('Cashflow forecast')}),
      el('p',{className:'page-head__sub',text:'Estimate future balances from recorded and scheduled activity. This is a scenario, not a prediction or financial advice.'})
    ])]),
    card({title:t('Scenario lab'),body:[
      el('div',{className:'finance-fields'},[
        el('label',{className:'finora-field'},[el('span',{text:'Forecast period'}),horizon]),
        el('label',{className:'finora-field'},[el('span',{text:'Extra income or expense every 30 days ('+currency+')'}),adjustment])
      ]),
      el('p',{className:'text-sm text-2',text:'Use a negative number for extra expenses. Other currencies are excluded. Unscheduled future activity is not assumed.'})
    ]}),output,loanPanel(currency),emergencyPanel(currency)
  ]);
}
