import { el, card, clear, append } from '../ui.js';
import { forecast } from '../finance.js';
import { formatMoney, todayISO } from '../utils.js';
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
      card({title:'Financial calendar',body:data.rows.length?data.rows.map(row=>el('div',{className:'finance-entry'},[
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
      el('h1',{className:'page-head__title',text:'Cashflow forecast'}),
      el('p',{className:'page-head__sub',text:'Estimate future balances from recorded and scheduled activity. This is a scenario, not a prediction or financial advice.'})
    ])]),
    card({title:'Scenario lab',body:[
      el('div',{className:'finance-fields'},[
        el('label',{className:'finora-field'},[el('span',{text:'Forecast period'}),horizon]),
        el('label',{className:'finora-field'},[el('span',{text:'Extra income or expense every 30 days ('+currency+')'}),adjustment])
      ]),
      el('p',{className:'text-sm text-2',text:'Use a negative number for extra expenses. Other currencies are excluded. Unscheduled future activity is not assumed.'})
    ]}),output
  ]);
}
