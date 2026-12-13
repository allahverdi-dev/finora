/**
 * Schema migrations.
 *
 * Each step upgrades a state object by exactly one version. Steps run in
 * order until the payload reaches SCHEMA_VERSION. They only need to reshape
 * data — `normalizeState` still validates the result afterwards, so a step
 * may be optimistic about types.
 *
 * A payload from a *newer* version than this build understands is passed
 * through untouched rather than mangled: normalisation will keep whatever it
 * recognises and report the rest. Downgrading is lossy but never destructive
 * to the original file the user exported.
 */

import { SCHEMA_VERSION } from './config.js';
import { isPlainObject } from './utils.js';

/**
 * version 1 -> 2
 *
 * v1 stored a single `recurring` array where paused items were expressed by
 * deleting `nextDate`. v2 renames the collection to `recurringItems`, makes
 * the paused state explicit via `active`, and adds `lastPaidDate` so that
 * marking an occurrence paid cannot create the same transaction twice.
 */
function v1ToV2(state) {
  const legacy = Array.isArray(state.recurring) ? state.recurring : [];
  const existing = Array.isArray(state.recurringItems) ? state.recurringItems : [];

  const converted = legacy.map((item) => ({
    ...item,
    active: item && typeof item.active === 'boolean' ? item.active : Boolean(item && item.nextDate),
    lastPaidDate: null
  }));

  const next = { ...state, recurringItems: [...existing, ...converted] };
  delete next.recurring;
  return next;
}

/**
 * version 2 -> 3
 *
 * Introduces `preferences.displayName`, the local display name used in
 * greetings and the sidebar. Existing installs simply gain an empty string —
 * that is what makes the "existing user, no name yet" onboarding gate work,
 * rather than anything about the user's financial data changing.
 */
function v2ToV3(state) {
  const preferences = isPlainObject(state.preferences) ? state.preferences : {};
  return {
    ...state,
    preferences: {
      ...preferences,
      displayName: typeof preferences.displayName === 'string' ? preferences.displayName : ''
    }
  };
}

/** Keyed by the version being upgraded *from*. */
const STEPS = {
  1: v1ToV2,
  2: v2ToV3,
  3: (state) => ({ ...state, transfers: Array.isArray(state.transfers) ? state.transfers : [] }),
  4: (state) => ({ ...state, debts: Array.isArray(state.debts) ? state.debts : [] })
};

/**
 * @param {object} raw   a plain object straight from storage or an import
 * @param {{issues: Array}} [report] optional collector for user-facing notes
 * @returns {object} a shallow-cloned payload at the current schema version
 */
export function migrate(raw, report) {
  if (!isPlainObject(raw)) return {};

  let state = { ...raw };
  let version = Number.isInteger(state.schemaVersion) ? state.schemaVersion : 1;

  if (version > SCHEMA_VERSION) {
    if (report) {
      report.issues.push({
        kind: 'repaired',
        count: 1,
        message: `This data was saved by a newer version of Finora (v${version}). ` +
                 'Anything this version does not recognise has been left out.'
      });
      report.repaired += 1;
    }
    return { ...state, schemaVersion: SCHEMA_VERSION };
  }

  const from = version;
  while (version < SCHEMA_VERSION) {
    const step = STEPS[version];
    if (!step) break;
    state = step(state);
    version += 1;
  }

  if (report && version !== from) {
    report.issues.push({
      kind: 'repaired',
      count: 1,
      message: `Saved data was upgraded from schema v${from} to v${version}.`
    });
    report.repaired += 1;
  }

  state.schemaVersion = SCHEMA_VERSION;
  return state;
}
