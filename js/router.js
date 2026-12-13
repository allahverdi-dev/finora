/**
 * Hash router.
 *
 * Hash routing is deliberate: Finora is a static site that must work when
 * opened from any subdirectory, or straight off a file system, with no server
 * rewrite rules. `#/transactions?type=expense` deep-links correctly and the
 * browser's own history gives back/forward for free.
 */

import { ROUTES } from './config.js';

const DEFAULT_ROUTE = '/';

/** Splits `#/transactions?type=expense` into its parts. */
export function parseHash(hash) {
  const raw = typeof hash === 'string' ? hash.replace(/^#/, '') : '';
  const [pathPart, queryPart = ''] = raw.split('?');

  let path = pathPart || DEFAULT_ROUTE;
  if (!path.startsWith('/')) path = `/${path}`;
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  if (!ROUTES.includes(path)) path = DEFAULT_ROUTE;

  const query = {};
  for (const [key, value] of new URLSearchParams(queryPart)) {
    query[key] = value;
  }

  return { path, query };
}

export function buildHash(path, query = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }
  const search = params.toString();
  return `#${path}${search ? `?${search}` : ''}`;
}

export function createRouter(onNavigate) {
  let current = parseHash(window.location.hash);
  let started = false;

  function handleChange() {
    const next = parseHash(window.location.hash);
    const sameRoute = next.path === current.path;
    current = next;
    onNavigate(next, { sameRoute });
  }

  return {
    start() {
      if (started) return;
      started = true;
      window.addEventListener('hashchange', handleChange);

      // The empty hash is already a valid overview. Avoid rewriting the URL
      // during first-run onboarding; normalize only an explicit invalid hash.
      const parsed = parseHash(window.location.hash);
      const canonical = buildHash(parsed.path, parsed.query);
      if (window.location.hash && window.location.hash !== canonical) {
        window.history.replaceState(null, '', canonical);
      }
      current = parsed;
      onNavigate(parsed, { sameRoute: false, initial: true });
    },

    current() {
      return current;
    },

    /** @param {{replace?: boolean}} [options] */
    navigate(path, query = {}, { replace = false } = {}) {
      const target = buildHash(path, query);
      if (window.location.hash === target) return;
      if (replace) {
        window.history.replaceState(null, '', target);
        handleChange();
      } else {
        window.location.hash = target;
      }
    },

    /** Updates only the query string of the current route, replacing history. */
    setQuery(query) {
      const target = buildHash(current.path, query);
      if (window.location.hash === target) return;
      window.history.replaceState(null, '', target);
      current = parseHash(target);
    }
  };
}
