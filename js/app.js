/**
 * Application entry point.
 *
 * Boot order matters: storage first (so nothing renders against an empty
 * state), then theme, then chrome, then the router. Rendering a view is
 * wrapped so that a fault in one screen shows a recoverable error rather than
 * a blank page.
 */

import { initStore, getState, getStatus, commit, subscribe, getWriteError } from './store.js';
import { setLanguage, t } from './i18n.js';
import { mirrorTheme } from './storage.js';
import { createRouter, buildHash } from './router.js';
import { createChrome } from './views/sidebar.js';
import { el, render, notice, toast, announce, button, clear, append } from './ui.js';
import { THEME_MIRROR_KEY } from './config.js';
import { debounce, todayISO, daysBetween } from './utils.js';
import { upcomingPayments } from './recurring.js';

import * as dashboardView from './views/dashboard.js';
import * as transactionsView from './views/transactions.js';
import * as budgetsView from './views/budgets.js';
import * as recurringView from './views/recurring.js';
import * as goalsView from './views/goals.js';
import * as analyticsView from './views/analytics.js';
import * as debtsView from './views/debts.js';
import * as accountsView from './views/accounts.js';
import * as planningView from './views/planning.js';
import * as settingsView from './views/settings.js';
import * as onboardingView from './views/onboarding.js';

const VIEWS = {
  '/': dashboardView,
  '/transactions': transactionsView,
  '/budgets': budgetsView,
  '/recurring': recurringView,
  '/goals': goalsView,
  '/analytics': analyticsView,
  '/accounts': accountsView,
  '/debts': debtsView,
  '/planning': planningView,
  '/settings': settingsView
};

const MOBILE_QUERY = '(max-width: 720px)';

/* ============================================================
   Theme
   ============================================================ */

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

function applyTheme(mode) {
  const isDark = mode === 'dark' || (mode === 'system' && darkQuery.matches);
  document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
  document.documentElement.dataset.themeMode = mode;
}

/* ============================================================
   Boot
   ============================================================ */

async function boot() {
  const bootNode = document.getElementById('boot');
  const shell = document.getElementById('shell');
  const main = document.getElementById('main');

  await initStore();
  setLanguage(getState().preferences.language);

  let chrome = null;
  const isMobile = () => window.matchMedia(MOBILE_QUERY).matches;

  /* ---------- Theme wiring ---------- */

  function setTheme(mode) {
    commit((state) => ({ ...state, preferences: { ...state.preferences, theme: mode } }));
    mirrorTheme(THEME_MIRROR_KEY, mode);
    applyTheme(mode);
    if (chrome) chrome.setThemeMode(mode);
    announce(`Theme set to ${mode === 'system' ? 'match system' : mode}.`);
  }

  applyTheme(getState().preferences.theme);

  // Following the system means reacting when the system changes.
  darkQuery.addEventListener('change', () => {
    if (getState().preferences.theme === 'system') applyTheme('system');
  });

  /* ---------- Onboarding gate ---------- */

  function onboardingHost() {
    shell.hidden = true;
    bootNode.hidden = true;

    let host = document.getElementById('onboarding-host');
    if (!host) {
      host = el('div', { id: 'onboarding-host' });
      document.body.insertBefore(host, document.getElementById('dialog-root'));
    }
    return host;
  }

  /**
   * Brand-new install: ask for a name, then hand off to the existing
   * demo/empty/import choice. The name is committed to the store before the
   * choices render, so every choice — including "Start with demo data",
   * which replaces the whole state — can carry it forward explicitly rather
   * than losing it.
   */
  function showWelcome() {
    const host = onboardingHost();
    render(host, onboardingView.renderWelcome({
      onContinue: (displayName) => {
        commit((state) => ({ ...state, preferences: { ...state.preferences, displayName } }));
        render(host, onboardingView.renderChoices({
          onDone: () => {
            host.remove();
            startApp();
          }
        }));
        host.querySelector('.choice')?.focus();
      }
    }));
    host.querySelector('#profile-name')?.focus();
  }

  /**
   * An existing install — financial data, onboarding already complete — that
   * predates the display-name feature. Asks only for a name, then goes
   * straight into the app. Nothing about the existing data is touched.
   */
  function showNameOnly() {
    const host = onboardingHost();
    render(host, onboardingView.renderWelcome({
      subtitle: 'One quick thing — what should Finora call you?',
      onContinue: (displayName) => {
        commit((state) => ({ ...state, preferences: { ...state.preferences, displayName } }));
        host.remove();
        startApp();
      }
    }));
    host.querySelector('#profile-name')?.focus();
  }

  /* ---------- View rendering ---------- */

  let currentRoute = '/';
  let renderScheduled = false;

  function renderRoute({ focusMain = false } = {}) {
    setLanguage(getState().preferences.language);
    const route = currentRoute;
    const view = VIEWS[route] || VIEWS['/'];

    try {
      const node = view.render({
        state: getState(),
        router,
        refresh: () => scheduleRender(),
        isMobile: isMobile(),
        onThemeChange: setTheme
      });
      render(main, [statusBanner(), node]);
    } catch (error) {
      console.error('[finora] view failed to render', error);
      render(main, [
        notice(
          'Something went wrong drawing this screen. Your data has not been changed. '
          + 'Reloading usually clears it.',
          { variant: 'danger', iconName: 'alert', title: 'This screen could not be displayed' }
        ),
        el('div', { className: 'mt-4 inline' }, [
          button('Reload Finora', { variant: 'primary', onClick: () => window.location.reload() }),
          el('a', { className: 'btn btn--secondary', href: buildHash('/'), text: 'Go to Overview' })
        ])
      ]);
    }

    if (chrome) {
      chrome.setLanguage();
      chrome.setActiveRoute(route);
      chrome.setProfile(getState().preferences.displayName);
    }
    if (focusMain) main.focus();
  }

  /**
   * Coalesces renders. A single user action often triggers several commits;
   * without this the screen would be rebuilt once per commit.
   *
   * A microtask rather than requestAnimationFrame: rAF is paused while a tab
   * is hidden, so a change committed just before the user switched away would
   * not appear when they came back. The microtask still runs after the current
   * synchronous block, which is all the coalescing this needs.
   */
  function scheduleRender(options) {
    if (renderScheduled) return;
    renderScheduled = true;
    queueMicrotask(() => {
      renderScheduled = false;
      renderRoute(options);
    });
  }

  /* ---------- Status banner ---------- */

  function statusBanner() {
    const status = getStatus();
    const writeError = getWriteError();
    const messages = [];

    if (!status.persistent) {
      messages.push(notice(
        'This browser is blocking storage, so nothing you enter will survive a reload. '
        + 'Export a JSON backup from Settings before you close the tab.',
        { variant: 'danger', iconName: 'alert', title: 'Data is not being saved' }
      ));
    } else if (status.driver === 'localstorage') {
      // Worth saying once, quietly: it works, but it is the fallback.
      messages.push(notice(
        'IndexedDB is unavailable, so Finora is using localStorage instead. Everything works, '
        + 'but very large datasets may be slower.',
        { variant: 'info', iconName: 'info' }
      ));
    }

    if (writeError) {
      messages.push(notice(
        'The last change could not be saved. This usually means the browser storage quota is full.',
        { variant: 'danger', iconName: 'alert', title: 'Save failed' }
      ));
    }

    if (status.loadError) {
      messages.push(notice(
        `Saved data could not be read (${status.loadError}), so Finora started fresh. `
        + 'If you have a JSON backup you can restore it from Settings.',
        { variant: 'warn', iconName: 'alert', title: 'Stored data could not be loaded' }
      ));
    }

    if (currentRoute === '/' && getState().preferences.reminders) {
      const state=getState(),today=todayISO();
      const due=upcomingPayments(state,7,today).filter(row=>!row.paid);
      if(due.length)messages.push(notice(due.length+' scheduled payments or receipts in the next 7 days.',{variant:'info',title:'Payment reminder'}));
      if(!state.preferences.lastBackupDate||daysBetween(state.preferences.lastBackupDate,today)>=30)
        messages.push(notice('Export a backup from Settings → Data. Browser storage is not a backup.',{variant:'info',title:'Backup reminder'}));
    }
    if (!messages.length) return null;
    return el('div', { className: 'stack mt-2', style: { marginBottom: 'var(--s-5)' } }, messages);
  }

  /* ---------- Router ---------- */

  const router = createRouter((location, meta) => {
    currentRoute = location.path;
    renderRoute({ focusMain: !meta.initial });
    if (!meta.sameRoute) window.scrollTo({ top: 0, behavior: 'auto' });
  });

  /* ---------- Global search ---------- */

  function wireGlobalSearch() {
    const form = document.getElementById('global-search-form');
    const input = document.getElementById('global-search');

    const go = debounce((value) => {
      router.navigate('/transactions', value ? { q: value } : {}, { replace: router.current().path === '/transactions' });
    }, 260);

    input.addEventListener('input', (event) => go(event.target.value));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      go.cancel();
      router.navigate('/transactions', input.value ? { q: input.value } : {});
    });
  }

  /* ---------- Start ---------- */

  function startApp() {
    bootNode.hidden = true;
    shell.hidden = false;

    if (!chrome) {
      chrome = createChrome({ onThemeChange: setTheme });
      chrome.setThemeMode(getState().preferences.theme);

      document.getElementById('topbar-add').addEventListener('click', async () => {
        const { openTransactionForm } = await import('./forms.js');
        openTransactionForm({ onSaved: () => scheduleRender() });
      });

      wireGlobalSearch();

      // Re-render on breakpoint changes: the ledger swaps between a table and
      // a list, and charts are sized differently.
      window.matchMedia(MOBILE_QUERY).addEventListener('change', () => scheduleRender());

      // Any state change from anywhere redraws the current screen.
      subscribe(() => scheduleRender());

      router.start();
    } else {
      renderRoute();
    }

    reportRepairs();
  }

  /** Tells the user, once, if their stored data needed fixing on load. */
  let repairsReported = false;
  function reportRepairs() {
    if (repairsReported) return;
    repairsReported = true;

    const status = getStatus();
    const report = status.report;
    if (!report || !report.changed) return;

    const parts = [];
    if (report.repaired) parts.push(`${report.repaired} repaired`);
    if (report.dropped) parts.push(`${report.dropped} could not be read`);

    toast(`Saved data needed attention: ${parts.join(', ')}.`, {
      duration: 9000,
      action: {
        label: 'Details',
        onClick: () => showRepairDetails(report)
      }
    });
  }

  async function showRepairDetails(report) {
    const { openDialog } = await import('./ui.js');
    const dialog = openDialog({
      title: 'What was changed on load',
      description: 'Finora validates everything it reads from storage. Nothing valid was removed.',
      body: el('ul', { className: 'stack' }, report.issues.map((issue) => el('li', { className: 'text-sm' }, [
        el('span', { className: `chip chip--${issue.kind === 'dropped' ? 'over' : 'warn'}` }, [
          el('span', { className: 'chip__dot' }),
          el('span', { text: issue.kind === 'dropped' ? 'Removed' : 'Repaired' })
        ]),
        el('span', { className: 'text-2', text: ` ${issue.count} × ${issue.message}` })
      ]))),
      footer: button('Close', { variant: 'primary', onClick: () => dialog.close() })
    });
  }

  /* ---------- Go ---------- */

  if (!getState().preferences.onboarded) {
    showWelcome();
  } else if (!getState().preferences.displayName) {
    // An install from before the display-name feature: everything else is
    // already set up, so ask only the one new question and move on.
    showNameOnly();
  } else {
    startApp();
  }
}

boot().catch((error) => {
  console.error('[finora] failed to start', error);
  const bootNode = document.getElementById('boot');
  if (!bootNode) return;
  clear(bootNode);
  append(bootNode, [
    el('div', { className: 'onboarding__panel' }, [
      el('h1', { className: 'onboarding__title', text: 'Finora could not start' }),
      el('p', { className: 'text-sm text-2', text: 'An unexpected error occurred while loading. Your saved data has not been changed.' }),
      el('p', { className: 'mono mt-2', text: String(error && error.message ? error.message : error) }),
      el('div', { className: 'mt-4' }, [
        el('button', {
          type: 'button',
          className: 'btn btn--primary',
          text: 'Reload',
          on: { click: () => window.location.reload() }
        })
      ])
    ])
  ]);
});
