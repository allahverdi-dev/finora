import { t } from '../i18n.js';
/**
 * First run.
 *
 * Two screens, chained by the caller in js/app.js:
 *
 *   renderWelcome  — a one-field "what should we call you" step. Used both
 *                    for a brand-new install (before the choices below) and,
 *                    on its own, for an existing install that predates the
 *                    display-name feature.
 *   renderChoices  — the original three honest choices: demo data, empty,
 *                    or import. Unchanged in spirit; each path now carries
 *                    the name just entered forward explicitly, because
 *                    replacing the whole state (demo data, an imported
 *                    backup) would otherwise silently drop it.
 *
 * Neither step is a carousel or marketing copy. Each replaces the whole
 * screen until something is chosen, because there is nothing meaningful to
 * show behind it.
 */

import { commit, replaceState, getState } from '../store.js';
import { el, icon, toast, field } from '../ui.js';
import { buildDemoState } from '../demo.js';
import { readBackup, readFileAsText } from '../import-export.js';
import { validateDisplayName } from '../profile.js';
import { TAGLINE } from '../config.js';

function brandHeader(title, subtitle) {
  return el('div', {}, [
    el('div', { className: 'onboarding__brand' }, [
      el('span', { className: 'brandmark', attrs: { 'aria-hidden': 'true' } }, [icon('chart', { size: 20 })]),
      el('span', { className: 'brandmark__word', text: 'Finora' })
    ]),
    el('h1', { className: 'onboarding__title mt-4', text: title }),
    el('p', { className: 'onboarding__tagline', text: subtitle })
  ]);
}

function privacyNote() {
  return el('p', {
    className: 'onboarding__foot',
    text: 'Everything stays in this browser. Finora has no account, no server and makes no network requests. '
      + 'Clearing your browser data will remove it, so export a backup if it matters.'
  });
}

/**
 * The "what should we call you" step. Not authentication, not an account —
 * a local display preference, validated the same way whether it is entered
 * here or edited later in Settings.
 *
 * @param {{onContinue: (name: string) => void, title?: string, subtitle?: string, submitLabel?: string}} options
 * @returns {HTMLElement}
 */
export function renderWelcome({
  onContinue,
  title = 'Welcome to Finora',
  subtitle = "Let's personalize your workspace.",
  submitLabel = 'Continue'
}) {
  const nameControl = field({
    id: 'profile-name',
    label: t('Your name'),
    input: el('input', {
      type: 'text',
      className: 'input',
      placeholder: 'e.g. Alex',
      attrs: {
        maxlength: '40',
        autocomplete: 'name',
        autocapitalize: 'words',
        spellcheck: 'false'
      }
    })
  });

  function submit(event) {
    if (event) event.preventDefault();
    const result = validateDisplayName(nameControl.input.value);
    if (!result.ok) {
      nameControl.setError(result.error);
      nameControl.input.focus();
      return;
    }
    onContinue(result.value);
  }

  const form = el('form', { className: 'stack', attrs: { novalidate: true } }, [
    nameControl.field,
    el('button', { type: 'submit', className: 'btn btn--primary', text: submitLabel })
  ]);
  form.addEventListener('submit', submit);

  const panel = el('div', { className: 'onboarding__panel' }, [
    brandHeader(title, subtitle),
    form,
    privacyNote()
  ]);

  return el('div', { className: 'onboarding' }, [panel]);
}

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
 * The demo / empty / import choice. Whichever is picked, the display name
 * already committed by the welcome step is carried forward explicitly.
 *
 * @param {{onDone: Function}} options
 * @returns {HTMLElement}
 */
export function renderChoices({ onDone }) {
  function finish() {
    // No replaceState here, so preferences — including displayName — are
    // simply spread forward untouched.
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

        // A backup carries its own profile if it has one — respect it,
        // since it may be someone else's device. Only fall back to the name
        // just typed when the backup has none of its own.
        const typedName = getState().preferences.displayName;
        replaceState({
          ...result.state,
          preferences: {
            ...result.state.preferences,
            onboarded: true,
            displayName: result.state.preferences.displayName || typedName
          }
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
    brandHeader('Welcome to Finora', TAGLINE),

    el('div', { className: 'choice-list' }, [
      choice({
        iconName: 'chart',
        name: t('Start with demo data'),
        description: 'Nine months of realistic sample transactions, budgets, subscriptions and goals. '
          + 'Good for a look around — you can clear it at any time.',
        onClick: () => {
          // buildDemoState() starts from a blank slate, so the name entered
          // moments ago has to be threaded through explicitly or it is lost.
          replaceState(buildDemoState({ displayName: getState().preferences.displayName }));
          onDone();
          toast('Demo data loaded. Clear it from Settings whenever you like.');
        }
      }),
      choice({
        iconName: 'plus',
        name: t('Start empty'),
        description: 'A clean slate with default categories and accounts. Add your first transaction yourself.',
        onClick: finish
      }),
      choice({
        iconName: 'upload',
        name: t('Import a backup'),
        description: 'Restore a Finora JSON export from another browser or device.',
        onClick: importBackup
      })
    ]),

    privacyNote()
  ]);

  return el('div', { className: 'onboarding' }, [panel]);
}
