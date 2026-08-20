/**
 * The single source of truth.
 *
 * The store owns state, notifies subscribers and persists changes. It knows
 * nothing about the DOM. Every mutation goes through `commit`, which runs the
 * updater, stamps `updatedAt`, notifies and schedules a debounced write.
 *
 * State is handed to subscribers as-is rather than cloned; views treat it as
 * read-only. Cloning a few thousand transactions on every keystroke would be
 * the wrong trade for a local-first app.
 */

import { createEmptyState, normalizeState } from './schema.js';
import { createStorage, mirrorTheme } from './storage.js';
import { THEME_MIRROR_KEY } from './config.js';
import { debounce, deepClone } from './utils.js';

const WRITE_DELAY_MS = 350;

let state = createEmptyState();
let storage = null;

/** @type {Set<(state: object) => void>} */
const listeners = new Set();

/** Populated at boot: what happened while loading, for the UI to surface. */
let bootStatus = {
  driver: 'memory',
  persistent: false,
  degradedReason: null,
  report: null,
  loadError: null
};

/* ============================================================
   Reads
   ============================================================ */

export function getState() {
  return state;
}

export function getStatus() {
  return bootStatus;
}

/** Subscribe to every change. Returns an unsubscribe function. */
export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify() {
  for (const listener of [...listeners]) {
    try {
      listener(state);
    } catch (error) {
      // One broken view must not stop the others from updating.
      console.error('[finora] subscriber failed', error);
    }
  }
}

/* ============================================================
   Persistence
   ============================================================ */

let pendingWriteError = null;

async function writeNow() {
  if (!storage) return;
  try {
    await storage.write(deepClone(state));
    if (pendingWriteError) {
      pendingWriteError = null;
      notify();
    }
  } catch (error) {
    pendingWriteError = error;
    console.error('[finora] could not save', error);
    notify();
  }
}

const scheduleWrite = debounce(writeNow, WRITE_DELAY_MS);

export function getWriteError() {
  return pendingWriteError;
}

/** Forces any pending write to land immediately (used before export/reset). */
export async function flush() {
  scheduleWrite.cancel();
  await writeNow();
}

/* ============================================================
   Writes
   ============================================================ */

/**
 * Applies an updater to the state.
 * @param {(draft: object) => object|void} updater  return a new state, or mutate the draft
 * @param {{persist?: boolean}} [options]  persist:false for ephemeral UI state
 */
export function commit(updater, { persist = true } = {}) {
  const next = updater(state);
  if (next && next !== state) state = next;
  notify();
  if (persist) scheduleWrite();
  return state;
}

/** Replaces the entire state — used by import, reset and demo seeding. */
export function replaceState(nextState) {
  const { state: normalized, report } = normalizeState(nextState);
  state = normalized;
  bootStatus = { ...bootStatus, report };
  mirrorTheme(THEME_MIRROR_KEY, state.preferences.theme);
  notify();
  scheduleWrite();
  return report;
}

/* ============================================================
   Boot
   ============================================================ */

/**
 * Loads persisted state, repairing whatever it finds.
 * Never throws: a broken store degrades to an empty one plus an explanation.
 */
export async function initStore() {
  storage = await createStorage();

  bootStatus = {
    driver: storage.name,
    persistent: storage.persistent,
    degradedReason: storage.degradedReason,
    report: null,
    loadError: null
  };

  let raw;
  try {
    raw = await storage.read();
  } catch (error) {
    // Corrupt JSON or a read failure. Keep going with a clean slate, but say so.
    bootStatus.loadError = error && error.message ? error.message : 'Stored data could not be read';
    raw = undefined;
  }

  if (raw === undefined || raw === null) {
    state = createEmptyState();
  } else {
    const { state: normalized, report } = normalizeState(raw);
    state = normalized;
    bootStatus.report = report;
  }

  mirrorTheme(THEME_MIRROR_KEY, state.preferences.theme);
  return state;
}

/** Wipes stored data and returns to a fresh install. */
export async function clearAll() {
  state = createEmptyState();
  notify();
  if (storage) {
    try {
      await storage.clear();
    } catch (error) {
      console.error('[finora] could not clear storage', error);
    }
  }
  await writeNow();
  return state;
}
