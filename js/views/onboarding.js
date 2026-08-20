/**
 * First run.
 *
 * Three honest choices, no carousel and no marketing. It replaces the whole
 * screen until one is picked, because there is nothing meaningful to show
 * behind it.
 */

import { commit, replaceState } from '../store.js';
import { el, icon, toast } from '../ui.js';
import { buildDemoState } from '../demo.js';
import { readBackup, readFileAsText } from '../import-export.js';
import { TAGLINE } from '../config.js';

function choice({ iconName, name, description, onClick }) {
  return el('button', { type: 'button', className: 'choice', on: { click: onClick } }, [
    el('span', { className: 'choice__icon', attrs: { 'aria-hidden': 'true' } }, [icon(iconName, { size: 19 })]),
    el('span', { className: 'choice__text' }, [
      el('span', { className: 'choice__name', text: name }),
      el('span', { className: 'choice__desc', text: description })
    ])
  ]);
}

/**
 * @param {{onDone: Function}} options
 * @returns {HTMLElement} a full-screen panel, mounted in place of the shell
 */
export function render({ onDone }) {
  function finish() {
    commit((state) => ({
      ...state,
      preferences: { ...state.preferences, onboarded: true }
    }));
    onDone();
  }

  async function importBackup() {
    const input = el('input', { type: 'file', className: 'sr-only', attrs: { accept: '.json,application/json' } });
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      input.remove();
      if (!file) return;

      try {
        const text = await readFileAsText(file);
        const result = readBackup(text);
        if (!result.ok) {
          toast(result.error, { variant: 'error' });
          return;
        }
        replaceState({
          ...result.state,
          preferences: { ...result.state.preferences, onboarded: true }
        });
        onDone();
        toast(`Restored ${result.state.transactions.length} transactions.`);
      } catch (error) {
        toast(error.message || 'That file could not be read.', { variant: 'error' });
      }
    });
    document.body.appendChild(input);
    input.click();
  }

  const panel = el('div', { className: 'onboarding__panel' }, [
    el('div', {}, [
      el('div', { className: 'onboarding__brand' }, [
        el('span', { className: 'brandmark', attrs: { 'aria-hidden': 'true' } }, [icon('chart', { size: 20 })]),
        el('span', { className: 'brandmark__word', text: 'Finora' })
      ]),
      el('h1', { className: 'onboarding__title mt-4', text: 'Welcome to Finora' }),
      el('p', { className: 'onboarding__tagline', text: TAGLINE })
    ]),

    el('div', { className: 'choice-list' }, [
      choice({
        iconName: 'chart',
        name: 'Start with demo data',
        description: 'Nine months of realistic sample transactions, budgets, subscriptions and goals. '
          + 'Good for a look around — you can clear it at any time.',
        onClick: () => {
          replaceState(buildDemoState());
          onDone();
          toast('Demo data loaded. Clear it from Settings whenever you like.');
        }
      }),
      choice({
        iconName: 'plus',
        name: 'Start empty',
        description: 'A clean slate with default categories and accounts. Add your first transaction yourself.',
        onClick: finish
      }),
      choice({
        iconName: 'upload',
        name: 'Import a backup',
        description: 'Restore a Finora JSON export from another browser or device.',
        onClick: importBackup
      })
    ]),

    el('p', {
      className: 'onboarding__foot',
      text: 'Everything stays in this browser. Finora has no account, no server and makes no network requests. '
        + 'Clearing your browser data will remove it, so export a backup if it matters.'
    })
  ]);

  return el('div', { className: 'onboarding' }, [panel]);
}
