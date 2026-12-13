/**
 * Settings: general, appearance, currency and data.
 *
 * Every destructive action asks first and states exactly what will be lost.
 * Imports never touch the store until the user has seen a preview and
 * confirmed it.
 */

import { commit, getState, getStatus, replaceState, clearAll, flush } from '../store.js';
import {
  el, card, button, toast, confirmDialog, openDialog, notice, select, announce, clear, append, field
} from '../ui.js';
import { LANGUAGES, t } from '../i18n.js';
import { encryptBackup, decryptBackup } from '../crypto-backup.js';
import { buildDemoState } from '../demo.js';
import { validateDisplayName } from '../profile.js';
import {
  buildBackup,
  readBackup,
  transactionsToCSV,
  buildImportPreview,
  previewToTransactions,
  downloadFile,
  exportFilename,
  readFileAsText,
  CSV_COLUMNS, parseCSV, mapHeaders
} from '../import-export.js';
import { addTransactions } from '../transactions.js';
import { CURRENCIES, CURRENCY_CODES } from '../config.js';
import { formatMoney, formatNumber, todayISO } from '../utils.js';

/* ============================================================
   Building blocks
   ============================================================ */

function settingRow({ name, description, control }) {
  return el('div', { className: 'setting-row' }, [
    el('div', { className: 'setting-row__text' }, [
      el('span', { className: 'setting-row__name', text: name }),
      description ? el('span', { className: 'setting-row__desc', text: description }) : null
    ]),
    el('div', { className: 'setting-row__control' }, [control])
  ]);
}

function labelledSelect(label, options, value, onChange) {
  const node = select(options, { value });
  node.setAttribute('aria-label', label);
  node.addEventListener('change', () => onChange(node.value));
  return node;
}

/* ============================================================
   CSV import flow
   ============================================================ */

function openImportPreview(preview, refresh) {
  const skipDuplicates = el('input', { type: 'checkbox', checked: true, id: 'import-skip-dupes' });

  const stats = el('div', { className: 'import-stats' }, [
    el('div', { className: 'import-stat import-stat--ok' }, [
      el('span', { className: 'import-stat__value', text: formatNumber(preview.validCount) }),
      el('span', { className: 'text-xs text-2', text: 'rows ready to import' })
    ]),
    el('div', { className: `import-stat${preview.invalidCount ? ' import-stat--bad' : ''}` }, [
      el('span', { className: 'import-stat__value', text: formatNumber(preview.invalidCount) }),
      el('span', { className: 'text-xs text-2', text: 'rows with problems' })
    ]),
    el('div', { className: `import-stat${preview.duplicateCount ? ' import-stat--dupe' : ''}` }, [
      el('span', { className: 'import-stat__value', text: formatNumber(preview.duplicateCount) }),
      el('span', { className: 'text-xs text-2', text: 'look like duplicates' })
    ])
  ]);

  // Show a bounded sample: enough to judge the mapping, not enough to hang.
  const sample = preview.rows.slice(0, 60);

  const table = el('div', { className: 'import-scroll' }, [
    el('table', { className: 'table preview-table' }, [
      el('caption', { className: 'sr-only', text: 'Preview of rows to import' }),
      el('thead', {}, [
        el('tr', {}, ['Line', 'Date', 'Description', 'Amount', 'Category', 'Status'].map(
          (header) => el('th', { attrs: { scope: 'col' }, text: header })
        ))
      ]),
      el('tbody', {}, sample.map((row) => el('tr', { dataset: { valid: String(row.valid) } }, [
        el('td', { className: 'num', text: String(row.line) }),
        el('td', { className: 'num', text: row.parsed ? row.parsed.date : '—' }),
        el('td', { className: 'truncate', text: row.parsed ? row.parsed.title : (row.raw.join(' ').slice(0, 40) || '—') }),
        el('td', { className: 'num', text: row.parsed ? formatMoney(row.parsed.amount, row.parsed.currency) : '—' }),
        el('td', { text: row.parsed ? row.parsed.categoryName : '—' }),
        el('td', {}, [
          row.valid
            ? (row.duplicate
                ? el('span', { className: 'chip chip--warn' }, [el('span', { className: 'chip__dot' }), el('span', { text: 'Duplicate' })])
                : el('span', { className: 'chip chip--ok' }, [el('span', { className: 'chip__dot' }), el('span', { text: 'Ready' })]))
            : el('span', { className: 'preview-table__reason text-xs', text: row.reason })
        ])
      ])))
    ])
  ]);

  const dialog = openDialog({
    title: 'Review before importing',
    description: `${formatNumber(preview.totalRows)} rows found. Nothing is saved until you confirm.`,
    wide: true,
    body: [
      stats,
      preview.unmatchedCategories.length
        ? notice(
            `These categories are not in Finora and will be imported as "Other": `
            + `${preview.unmatchedCategories.slice(0, 6).join(', ')}`
            + `${preview.unmatchedCategories.length > 6 ? `, and ${preview.unmatchedCategories.length - 6} more` : ''}.`,
            { variant: 'info', iconName: 'info' }
          )
        : null,
      preview.truncated
        ? notice(`Only the first ${formatNumber(preview.rows.length)} rows will be imported.`, { variant: 'warn', iconName: 'alert' })
        : null,
      el('label', { className: 'inline text-sm' }, [
        skipDuplicates,
        el('span', { text: 'Skip rows that look like duplicates' })
      ]),
      sample.length < preview.rows.length
        ? el('p', { className: 'text-xs text-3', text: `Showing the first ${sample.length} of ${preview.rows.length} rows.` })
        : null,
      table
    ],
    footer: [
      button('Cancel', { variant: 'ghost', onClick: () => dialog.close() }),
      button('Import', {
        variant: 'primary',
        attrs: preview.validCount ? {} : { disabled: true },
        onClick: () => {
          const records = previewToTransactions(preview, { skipDuplicates: skipDuplicates.checked });
          if (!records.length) {
            toast('Nothing was imported — every valid row was a duplicate.', { variant: 'error' });
            dialog.close();
            return;
          }
          addTransactions(records);
          dialog.close();
          refresh();
          toast(`Imported ${records.length} ${records.length === 1 ? 'transaction' : 'transactions'}.`);
          announce(`${records.length} transactions imported.`);
        }
      })
    ]
  });

  return dialog;
}

function pickFile(accept) {
  return new Promise((resolve) => {
    const input = el('input', { type: 'file', className: 'sr-only', attrs: { accept } });
    input.addEventListener('change', () => {
      resolve(input.files && input.files[0] ? input.files[0] : null);
      input.remove();
    });
    // Cancelling the picker fires no event, so the promise simply never
    // resolves; the detached input is garbage-collected with it.
    document.body.appendChild(input);
    input.click();
  });
}

async function handleCsvFile(file, refresh) {
  try {
    const text=await readFileAsText(file);
    const header=parseCSV(text)[0];
    if(!header?.length)throw new Error('The CSV is empty.');
    const {mapping}=mapHeaders(header);
    const fields=['date','title','amount','type','category','account','currency','notes'];
    const controls=new Map();
    const fieldsUI=fields.map(key=>{
      const control=el('select',{className:'finora-control'},[
        el('option',{value:'',text:'Not mapped'}),
        ...header.map((name,index)=>el('option',{value:String(index),text:(name||'Unnamed')+' (column '+(index+1)+')'}))
      ]);
      control.value=mapping[key]===undefined?'':String(mapping[key]);
      controls.set(key,control);
      return el('label',{className:'finora-field'},[el('span',{text:key+(['date','title','amount'].includes(key)?' (required)':'')}),control]);
    });
    const order=el('select',{className:'finora-control'},[el('option',{value:'day-first',text:'Day/month/year'}),el('option',{value:'month-first',text:'Month/day/year'})]);
    const error=el('p',{attrs:{role:'alert'}});
    const dialog=openDialog({title:'Map CSV columns',wide:true,body:[
      el('p',{text:'Match the columns in your file to Finora fields. Review the preview before saving.'}),
      el('div',{className:'finance-fields'},fieldsUI),
      el('label',{className:'finora-field'},[el('span',{text:'Ambiguous date order'}),order]),error
    ],footer:[
      button('Cancel',{variant:'ghost',onClick:()=>dialog.close()}),
      button('Preview',{variant:'primary',onClick:()=>{
        const columnMapping=Object.fromEntries([...controls].filter(([,control])=>control.value!=='').map(([key,control])=>[key,Number(control.value)]));
        const preview=buildImportPreview(text,{columnMapping,dateOrder:order.value});
        if(!preview.ok){error.textContent=preview.error;return;}
        dialog.close();openImportPreview(preview,refresh);
      }})
    ]});
  }catch(error){toast(error.message||'The file could not be read.',{variant:'error'});}
}

async function handleJsonFile(file, refresh) {
  try {
    const text = await readFileAsText(file);
    const result = readBackup(text);

    if (!result.ok) {
      toast(result.error, { variant: 'error' });
      return;
    }

    const counts = [
      `${result.state.transactions.length} transactions`,
      `${result.state.budgets.length} budgets`,
      `${result.state.recurringItems.length} recurring items`,
      `${result.state.goals.length} goals`
    ].join(', ');

    const confirmed = await confirmDialog({
      title: 'Replace all data?',
      message: `The backup contains ${counts}. Importing it replaces everything currently in Finora.`,
      confirmLabel: 'Replace data',
      danger: true,
      detail: result.report && result.report.changed
        ? notice(
            `${result.report.repaired} ${result.report.repaired === 1 ? 'record was' : 'records were'} repaired and `
            + `${result.report.dropped} could not be read.`,
            { variant: 'warn', iconName: 'alert' }
          )
        : null
    });

    if (!confirmed) return;

    replaceState(result.state);
    refresh();
    toast('Backup restored.');
  } catch (error) {
    toast(error.message || 'The file could not be read.', { variant: 'error' });
  }
}

/* ============================================================
   Panels
   ============================================================ */

/**
 * Local display name only — not an account screen. Saves on blur or Enter,
 * using the same validation as the onboarding name step, and pushes the
 * change straight through the store so the dashboard greeting and sidebar
 * avatar update without a reload.
 */
function profilePanel(state, refresh) {
  const nameControl = field({
    id: 'profile-settings-name',
    label: t('Name'),
    hint: 'Shown in greetings and the sidebar. Stored only in this browser.',
    input: el('input', {
      type: 'text',
      className: 'input',
      value: state.preferences.displayName || '',
      attrs: { maxlength: '40', autocomplete: 'name', spellcheck: 'false' }
    })
  });

  // Tracked locally rather than read back from `state` (a fixed snapshot
  // from when this panel was built), so that Enter-then-blur firing save()
  // twice in the same interaction commits and toasts only once.
  let lastSaved = state.preferences.displayName || '';

  function save() {
    const result = validateDisplayName(nameControl.input.value);
    if (!result.ok) {
      nameControl.setError(result.error);
      return;
    }
    nameControl.setError('');
    if (result.value === lastSaved) return;
    lastSaved = result.value;

    commit((current) => ({
      ...current,
      preferences: { ...current.preferences, displayName: result.value }
    }));
    toast('Name updated.');
    refresh();
  }

  // Enter saves immediately, so it works even where a programmatic blur
  // does not fire; it then blurs as well, purely for the usual "click away"
  // feel. Clicking or tabbing elsewhere saves on its own via blur.
  nameControl.input.addEventListener('blur', save);
  nameControl.input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      save();
      nameControl.input.blur();
    }
  });

  return card({
    title: t('Profile'),
    flush: true,
    body: [
      el('div', { className: 'setting-row setting-row--stack' }, [nameControl.field])
    ]
  });
}

function recordBackupExport(){
  commit(s=>({...s,preferences:{...s.preferences,lastBackupDate:todayISO()}}));
}
function generalPanel(state, refresh) {
  return card({
    title: t('General'),
    flush: true,
    body: [
      settingRow({
        name: t('Language'),
        description: 'Beta translations cover navigation and selected controls; remaining text stays English.',
        control: labelledSelect(t('Language'), LANGUAGES, state.preferences.language || 'en', value=>{
          commit(s=>({...s,preferences:{...s.preferences,language:value}}));refresh();
        })
      }),
      settingRow({
        name: 'In-app reminders',
        description: 'Show upcoming payments and monthly backup reminders on the overview while Finora is open. No background or push alerts.',
        control: labelledSelect('In-app reminders',[{value:'off',label:'Off'},{value:'on',label:'On'}],state.preferences.reminders?'on':'off',value=>{
          commit(s=>({...s,preferences:{...s.preferences,reminders:value==='on'}}));refresh();
        })
      }),
      settingRow({
        name: t('Default account'),
        description: 'Pre-selected when adding a transaction.',
        control: labelledSelect(
          'Default account',
          state.accounts.filter(a=>!a.archived).map((account) => ({ value: account.id, label: account.name })),
          state.preferences.defaultAccountId,
          (value) => {
            commit((current) => ({
              ...current,
              preferences: { ...current.preferences, defaultAccountId: value }
            }));
            toast('Default account updated.');
            refresh();
          }
        )
      }),
      settingRow({
        name: 'Financial month starts on',
        description: 'Choose a day other than the 1st if your pay cycle does not follow the calendar month. '
          + 'Budgets and monthly totals follow this setting.',
        control: labelledSelect(
          'Financial month start day',
          [
            { value: '1', label: '1st (calendar month)' },
            ...Array.from({ length: 27 }, (unused, index) => ({
              value: String(index + 2),
              label: `${index + 2}${[1, 21].includes(index + 2) ? 'st' : [2, 22].includes(index + 2) ? 'nd' : [3, 23].includes(index + 2) ? 'rd' : 'th'} of the previous month`
            }))
          ],
          String(state.preferences.monthStartDay),
          (value) => {
            commit((current) => ({
              ...current,
              preferences: { ...current.preferences, monthStartDay: Number(value) }
            }));
            toast('Financial month updated.');
            refresh();
          }
        )
      })
    ]
  });
}

function appearancePanel(state, onThemeChange) {
  return card({
    title: t('Appearance'),
    flush: true,
    body: [
      settingRow({
        name: 'Theme',
        description: 'System follows your device setting and updates when it changes.',
        control: labelledSelect(
          'Theme',
          [
            { value: 'system', label: 'Match system' },
            { value: 'light', label: t('Light') },
            { value: 'dark', label: t('Dark') }
          ],
          state.preferences.theme,
          (value) => onThemeChange(value)
        )
      })
    ]
  });
}

function currencyPanel(state, refresh) {
  const inUse = new Set(state.transactions.map((tx) => tx.currency));

  return card({
    title: t('Currency'),
    flush: true,
    body: [
      settingRow({
        name: t('Default currency'),
        description: 'Used for new records and for every total on the dashboard. '
          + 'Finora does not convert between currencies, so amounts in other currencies are always shown separately.',
        control: labelledSelect(
          'Default currency',
          CURRENCY_CODES.map((code) => ({ value: code, label: `${code} — ${CURRENCIES[code].name}` })),
          state.preferences.currency,
          (value) => {
            commit((current) => ({
              ...current,
              preferences: { ...current.preferences, currency: value }
            }));
            toast(`Default currency set to ${value}.`);
            refresh();
          }
        )
      }),
      inUse.size > 1
        ? el('div', { className: 'setting-row' }, [
            notice(
              `Your data uses ${[...inUse].sort().join(', ')}. Totals are calculated per currency and never added together.`,
              { variant: 'info', iconName: 'info' }
            )
          ])
        : null
    ]
  });
}

function encryptedBackupPanel(refresh) {
  const password = el('input',{className:'input',type:'password',attrs:{autocomplete:'new-password',maxlength:'1024'}});
  const confirm = el('input',{className:'input',type:'password',attrs:{autocomplete:'new-password',maxlength:'1024'}});
  const file = el('input',{type:'file',attrs:{accept:'.finora,.json,application/json'}});
  const restorePassword = el('input',{className:'input',type:'password',attrs:{autocomplete:'current-password',maxlength:'1024'}});
  const message=el('p',{className:'text-sm',attrs:{role:'status'}});
  const labelled=(title,node)=>el('label',{className:'finora-field'},[el('span',{text:title}),node]);
  const exportButton=button('Download encrypted backup',{variant:'secondary',onClick:async()=>{
    exportButton.disabled=true;
    try{
      if(password.value!==confirm.value)throw new Error('Passwords must match.');
      await flush();
      const encrypted=await encryptBackup(JSON.stringify(buildBackup(getState())),password.value);
      downloadFile(exportFilename('finora'),encrypted,'application/json');
      password.value='';confirm.value='';recordBackupExport();toast('Encrypted backup download initiated.');
    }catch(error){message.textContent=error.message}
    finally{exportButton.disabled=false}
  }});
  const importButton=button('Restore encrypted backup',{variant:'secondary',onClick:async()=>{
    importButton.disabled=true;
    try{
      const encrypted=await readFileAsText(file.files?.[0],{maxBytes:22*1024*1024});
      const plain=await decryptBackup(encrypted,restorePassword.value);
      const envelope=JSON.parse(plain);
      if(envelope?.app!=='Finora'||!Array.isArray(envelope?.data?.transactions))throw new Error('Not a Finora backup.');
      const result=readBackup(plain);
      if(!result.ok)throw new Error(result.error);
      if(!await confirmDialog({title:'Replace all Finora data?',message:'This replaces your current local data with the decrypted backup. Export your current data first if needed.',confirmLabel:'Replace data',danger:true}))return;
      replaceState(result.state);refresh();toast('Encrypted backup restored.');
    }catch(error){message.textContent=error.message}
    finally{restorePassword.value='';importButton.disabled=false}
  }});
  return el('div',{className:'stack',style:{padding:'var(--s-4)'}},[
    el('h3',{text:'Encrypted backups'}),
    el('p',{className:'text-sm text-2',text:'AES-256-GCM protected backup files. Use a strong password; it cannot be recovered. Live browser data is not encrypted by this feature.'}),
    labelled('Backup password (12+ characters)',password),labelled('Confirm backup password',confirm),exportButton,
    labelled('Encrypted backup file',file),labelled('Restore password',restorePassword),importButton,message
  ]);
}

function dataPanel(state, refresh) {
  const status = getStatus();

  const rows = [
    settingRow({
      name: 'Export JSON backup',
      description: 'Everything: transactions, transfers, debts, budgets, recurring items, goals and settings.',
      control: button('Export JSON', {
        variant: 'secondary',
        iconName: 'download',
        onClick: async () => {
          await flush();
          downloadFile(exportFilename('json'), JSON.stringify(buildBackup(getState()), null, 2), 'application/json');
          recordBackupExport();
          toast('Backup download initiated.');
        }
      })
    }),
    settingRow({
      name: 'Import JSON backup',
      description: 'Replaces everything currently stored. You will be asked to confirm.',
      control: button('Import JSON', {
        variant: 'secondary',
        iconName: 'upload',
        onClick: async () => {
          const file = await pickFile('.json,application/json');
          if (file) handleJsonFile(file, refresh);
        }
      })
    }),
    settingRow({
      name: 'Export transactions as CSV',
      description: `Columns: ${CSV_COLUMNS.join(', ')}.`,
      control: button('Export CSV', {
        variant: 'secondary',
        iconName: 'download',
        onClick: () => {
          if (!state.transactions.length) {
            toast('There are no transactions to export.', { variant: 'error' });
            return;
          }
          downloadFile(exportFilename('csv'), transactionsToCSV(state), 'text/csv');
          toast(`Exported ${state.transactions.length} transactions.`);
        }
      })
    }),
    settingRow({
      name: 'Import transactions from CSV',
      description: 'Shows a preview with row-by-row validation before anything is saved.',
      control: button('Import CSV', {
        variant: 'secondary',
        iconName: 'upload',
        onClick: async () => {
          const file = await pickFile('.csv,text/csv');
          if (file) handleCsvFile(file, refresh);
        }
      })
    }),
    settingRow({
      name: 'Reset to demo data',
      description: 'Replaces everything with a fresh set of realistic sample data.',
      control: button('Load demo data', {
        variant: 'secondary',
        onClick: async () => {
          const confirmed = await confirmDialog({
            title: 'Replace everything with demo data?',
            message: 'Your current transactions, transfers, debts, budgets, recurring items and goals will be deleted and replaced with sample data.',
            confirmLabel: 'Load demo data',
            danger: true
          });
          if (!confirmed) return;
          // Resetting to demo data must not erase who is using the app.
          replaceState(buildDemoState({ displayName: getState().preferences.displayName }));
          refresh();
          toast('Demo data loaded.');
        }
      })
    }),
    el('div', { className: 'setting-row setting-row--danger' }, [
      el('div', { className: 'setting-row__text' }, [
        el('span', { className: 'setting-row__name', text: 'Delete all data' }),
        el('span', {
          className: 'setting-row__desc',
          text: 'Permanently removes everything stored in this browser. Export a backup first if you might want it back.'
        })
      ]),
      el('div', { className: 'setting-row__control' }, [
        button('Delete everything', {
          variant: 'danger',
          iconName: 'trash',
          onClick: async () => {
            const confirmed = await confirmDialog({
              title: 'Delete all Finora data?',
              message: `This removes ${state.transactions.length} transactions, ${state.budgets.length} budgets, `
                + `${state.recurringItems.length} recurring items and ${state.goals.length} goals from this browser. `
                + 'This cannot be undone.',
              confirmLabel: 'Delete everything',
              danger: true
            });
            if (!confirmed) return;
            await clearAll();
            window.location.hash = '#/';
            refresh();
            toast('All data deleted.');
          }
        })
      ])
    ])
  ];

  return card({
    title: t('Data'),
    flush: true,
    body: [
      status.persistent
        ? null
        : el('div', { className: 'setting-row' }, [
            notice(
              'Storage is blocked in this browser, so nothing will be saved when you close the tab. '
              + 'Export a backup before leaving.',
              { variant: 'danger', iconName: 'alert', title: 'Data is not being saved' }
            )
          ]),
      ...rows,
      encryptedBackupPanel(refresh)
    ]
  });
}

function aboutPanel() {
  const status = getStatus();
  return card({
    title: t('About'),
    body: [
      el('p', { className: 'text-sm text-2', text: 'Finora keeps everything in this browser. No account, no server, no network requests.' }),
      el('dl', { className: 'stack mt-4' }, [
        el('div', { className: 'row-between' }, [
          el('dt', { className: 'text-sm text-2', text: 'Storage' }),
          el('dd', { className: 'text-sm', text: status.driver === 'indexeddb' ? 'IndexedDB' : status.driver === 'localstorage' ? 'localStorage (fallback)' : 'Memory only' })
        ]),
        el('div', { className: 'row-between' }, [
          el('dt', { className: 'text-sm text-2', text: 'Data schema' }),
          el('dd', { className: 'text-sm num', text: `v${getState().schemaVersion}` })
        ])
      ])
    ]
  });
}

/* ============================================================
   View
   ============================================================ */

const PANELS = [
  { id: 'profile', label: t('Profile') },
  { id: 'general', label: t('General') },
  { id: 'appearance', label: t('Appearance') },
  { id: 'currency', label: t('Currency') },
  { id: 'data', label: t('Data') },
  { id: 'about', label: t('About') }
];

export function render({ state, router, refresh, onThemeChange }) {
  const query = router.current().query;
  const activeId = PANELS.some((panel) => panel.id === query.panel) ? query.panel : 'profile';

  const panelHost = el('div', { className: 'settings-panels' });

  function renderPanel(id) {
    clear(panelHost);
    const current = getState();
    const node = id === 'profile' ? profilePanel(current, refresh)
      : id === 'general' ? generalPanel(current, refresh)
        : id === 'appearance' ? appearancePanel(current, onThemeChange)
          : id === 'currency' ? currencyPanel(current, refresh)
            : id === 'data' ? dataPanel(current, refresh)
              : aboutPanel();
    append(panelHost, [node]);
  }

  const nav = el('nav', { className: 'settings-nav', attrs: { 'aria-label': 'Settings sections' } },
    PANELS.map((panel) => el('button', {
      type: 'button',
      className: 'settings-nav__item',
      text: t(panel.label),
      attrs: { 'aria-current': String(panel.id === activeId) },
      on: {
        click: () => {
          router.setQuery({ panel: panel.id });
          refresh();
        }
      }
    })));

  renderPanel(activeId);

  return el('div', { className: 'stack' }, [
    el('header', { className: 'page-head' }, [
      el('div', { className: 'page-head__text' }, [
        el('p', { className: 'page-head__eyebrow', text: 'Preferences' }),
        el('h1', { className: 'page-head__title', text: t('Settings') })
      ])
    ]),
    el('div', { className: 'settings-grid' }, [nav, panelHost])
  ]);
}
