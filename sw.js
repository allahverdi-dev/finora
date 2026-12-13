/* Versioned same-origin application shell only. No personal data. */
const CACHE = 'finora-shell-v1.1-draft12';
const SHELL = [
  "./index.html",
  "./manifest.webmanifest",
  "./assets/favicon.svg",
  "./css/analytics.css",
  "./css/base.css",
  "./css/budgets.css",
  "./css/charts.css",
  "./css/components.css",
  "./css/dashboard.css",
  "./css/goals.css",
  "./css/layout.css",
  "./css/recurring.css",
  "./css/reset.css",
  "./css/responsive.css",
  "./css/settings.css",
  "./css/tokens.css",
  "./css/transactions.css",
  "./css/utilities.css",
  "./js/accounts.js",
  "./js/analytics.js",
  "./js/app.js",
  "./js/budgets.js",
  "./js/categories.js",
  "./js/charts.js",
  "./js/config.js",
  "./js/demo.js",
  "./js/finance.js",
  "./js/forms.js",
  "./js/goals.js",
  "./js/import-export.js",
  "./js/migrations.js",
  "./js/profile.js",
  "./js/recurring.js",
  "./js/router.js",
  "./js/schema.js",
  "./js/storage.js",
  "./js/store.js",
  "./js/transactions.js",
  "./js/ui.js",
  "./js/utils.js",
  "./js/views/accounts.js",
  "./js/views/debts.js",
  "./js/views/analytics.js",
  "./js/views/budgets.js",
  "./js/views/dashboard.js",
  "./js/views/goals.js",
  "./js/views/onboarding.js",
  "./js/views/planning.js",
  "./js/views/recurring.js",
  "./js/views/settings.js",
  "./js/views/sidebar.js",
  "./js/views/transactions.js",
  "./js/pwa.js",
  "./js/i18n.js",
  "./js/crypto-backup.js",
  "./css/planning.css"
];
const urls = new Set(SHELL.map(path => new URL(path, self.registration.scope).href));
const indexURL = new URL('index.html',self.registration.scope).href;
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll([...urls].map(url=>new Request(url,{cache:'reload'})))));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key=>key.startsWith('finora-shell-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.hash = '';
  if (event.request.mode === 'navigate' && (url.href.split('?')[0]===self.registration.scope || url.href.split('?')[0]===indexURL)) {
    // Use the same versioned shell as its scripts to avoid mixed releases.
    event.respondWith(caches.open(CACHE).then(cache=>cache.match(indexURL)).then(hit=>hit||fetch(event.request)));
    return;
  }
  if (!urls.has(url.href)) return;
  event.respondWith(caches.open(CACHE).then(cache=>cache.match(event.request).then(hit=>hit||fetch(event.request))));
});
