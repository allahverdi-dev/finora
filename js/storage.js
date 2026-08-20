/**
 * Persistence layer.
 *
 * Order of preference:
 *   1. IndexedDB  — the primary store.
 *   2. localStorage — fallback when IndexedDB is missing, blocked or errors.
 *   3. memory     — last resort so the app still runs; nothing survives reload.
 *
 * The whole application state is written as one record. Finora's dataset is
 * small (thousands of transactions at most) and a single atomic record removes
 * a whole class of partial-write bugs. Writes are debounced by the store.
 */

import { DB_NAME, DB_STORE, STORAGE_KEY } from './config.js';

const OPEN_TIMEOUT_MS = 2000;

/* ============================================================
   IndexedDB driver
   ============================================================ */

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined' || !indexedDB) {
      reject(new Error('IndexedDB is not available'));
      return;
    }

    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };

    // Private-browsing modes can leave the request pending forever.
    const timer = setTimeout(() => finish(reject, new Error('IndexedDB open timed out')), OPEN_TIMEOUT_MS);

    let request;
    try {
      request = indexedDB.open(DB_NAME, 1);
    } catch (error) {
      clearTimeout(timer);
      finish(reject, error);
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
    };
    request.onsuccess = () => {
      clearTimeout(timer);
      finish(resolve, request.result);
    };
    request.onerror = () => {
      clearTimeout(timer);
      finish(reject, request.error || new Error('IndexedDB open failed'));
    };
    request.onblocked = () => {
      clearTimeout(timer);
      finish(reject, new Error('IndexedDB is blocked by another tab'));
    };
  });
}

function idbRequest(store, action) {
  return new Promise((resolve, reject) => {
    let request;
    try {
      request = action(store);
    } catch (error) {
      reject(error);
      return;
    }
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed'));
  });
}

function createIdbDriver(db) {
  const run = (mode, action) => new Promise((resolve, reject) => {
    let transaction;
    try {
      transaction = db.transaction(DB_STORE, mode);
    } catch (error) {
      reject(error);
      return;
    }
    const store = transaction.objectStore(DB_STORE);
    let result;
    idbRequest(store, action).then((value) => { result = value; }, reject);
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = () => reject(transaction.error || new Error('Transaction aborted'));
    transaction.onerror = () => reject(transaction.error || new Error('Transaction failed'));
  });

  return {
    name: 'indexeddb',
    read: () => run('readonly', (store) => store.get(STORAGE_KEY)),
    write: (value) => run('readwrite', (store) => store.put(value, STORAGE_KEY)),
    clear: () => run('readwrite', (store) => store.delete(STORAGE_KEY))
  };
}

/* ============================================================
   localStorage driver
   ============================================================ */

function localStorageWorks() {
  try {
    const probe = '__finora_probe__';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

function createLocalDriver() {
  return {
    name: 'localstorage',
    async read() {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw === null) return undefined;
      // Corrupt JSON must not take the app down; the caller decides what to do.
      try {
        return JSON.parse(raw);
      } catch (error) {
        throw Object.assign(new Error('Stored data is not valid JSON'), { corrupt: true, cause: error });
      }
    },
    async write(value) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    },
    async clear() {
      localStorage.removeItem(STORAGE_KEY);
    }
  };
}

/* ============================================================
   Memory driver
   ============================================================ */

function createMemoryDriver() {
  let value;
  return {
    name: 'memory',
    async read() { return value; },
    async write(next) { value = next; },
    async clear() { value = undefined; }
  };
}

/* ============================================================
   Public API
   ============================================================ */

/**
 * Picks the best available driver.
 * @returns {Promise<{name:string, persistent:boolean, degradedReason:string|null,
 *   read:Function, write:Function, clear:Function}>}
 */
export async function createStorage() {
  let degradedReason = null;

  try {
    const db = await openDatabase();
    const driver = createIdbDriver(db);
    // Prove it actually reads before committing to it.
    await driver.read();
    return { ...driver, persistent: true, degradedReason: null };
  } catch (error) {
    degradedReason = `IndexedDB unavailable (${error && error.message ? error.message : 'unknown error'})`;
  }

  if (localStorageWorks()) {
    return { ...createLocalDriver(), persistent: true, degradedReason };
  }

  return {
    ...createMemoryDriver(),
    persistent: false,
    degradedReason: `${degradedReason}; localStorage is also blocked`
  };
}

/**
 * Mirrors the theme choice into localStorage so the inline boot script in
 * index.html can apply it synchronously, before the first paint.
 * Failure here is cosmetic only and must never break startup.
 */
export function mirrorTheme(key, mode) {
  try {
    localStorage.setItem(key, mode);
  } catch {
    /* storage blocked — the theme simply will not survive a reload */
  }
}
