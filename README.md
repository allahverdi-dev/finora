# Finora

**Understand where your money goes. Plan what comes next.**

Finora is a local-first personal finance dashboard. It tracks income and expenses,
shows you monthly cashflow, keeps category budgets honest, follows subscriptions and
recurring bills, and works out what your savings goals actually require each month.

Everything lives in your browser. There is no account, no server, and no network
request of any kind after the page has loaded.

- **Live demo:** _(deployment link goes here)_
- **Screenshots:** _(add `docs/screenshots/` images here)_

---

## Contents

- [Features](#features)
- [Technology](#technology)
- [Architecture](#architecture)
- [Project structure](#project-structure)
- [State model](#state-model)
- [Storage strategy](#storage-strategy)
- [Privacy](#privacy)
- [Security](#security)
- [Responsive behaviour](#responsive-behaviour)
- [Accessibility](#accessibility)
- [Running locally](#running-locally)
- [Tests](#tests)
- [Limitations](#limitations)
- [Future improvements](#future-improvements)
- [AI-Assisted Development](#ai-assisted-development)
- [License](#license)
- [Author](#author)

---

## Features

### Overview
A month at a glance: total balance, income, spending and the amount saved, each with a
comparison against the previous month. Below that, a cashflow chart, a spending
breakdown by category, recent transactions, payments due in the next 30 days, budget
progress, and a small set of financial-health figures. Every number is derived from
your transactions at render time — nothing is stored pre-computed, so nothing can drift
out of step. Changing the selected month recalculates the whole screen.

### Transactions
Full create, edit and delete, with search across descriptions, notes and category names.
Filter by date range, category, account, income/expense, and whether an entry came from a
recurring item. Sort by description, category, date or amount. Deleting asks for
confirmation *and* offers an undo, because a mis-click on a money record should never be
final. Filters and sorting live in the URL, so any view of the ledger can be bookmarked
or reached with the back button.

### Budgets
Monthly limits per category. Each budget reports allocated, spent, remaining and
percentage used, with three states — on track, approaching limit, over budget. The state
is carried by a text label and a chip as well as by colour. One budget per category per
month is enforced at both the form and the storage layer. Budgets can be copied forward
from the previous month.

### Recurring and subscriptions
Bills, subscriptions and recurring income on weekly, monthly, quarterly or yearly
schedules. Each is normalised to a monthly-equivalent figure, which is the only honest way
to compare a weekly transit pass with a yearly subscription. Items can be paused and
resumed. Occurrences due in the next 30 days are listed, and marking one paid creates the
matching transaction — once, never twice, and without skipping any occurrence in between.

### Goals
Savings goals with progress, remaining amount, months left and a suggested monthly
contribution. Goals without a target date are a first-class case: they show progress and
simply do not suggest a monthly figure, rather than inventing a deadline you never set.

### Analytics
Income, spending, cashflow and savings rate over 1, 3, 6 or 12 months, with category
rankings and a month-by-month table. Every chart is accompanied by the same figures in a
table and in a written summary.

### Import / export
JSON backup export and import, and CSV export and import for transactions. CSV import
shows a row-by-row preview with validation and duplicate detection before anything is
saved.

---

## Technology

- HTML5, CSS3, vanilla JavaScript (ES modules)
- **Zero runtime dependencies.** No framework, no CSS framework, no charting library,
  no polyfills, no web fonts.
- **No build step.** The files served are the files written.
- Browser APIs used: IndexedDB, localStorage, `Intl.NumberFormat`, `Intl.DateTimeFormat`,
  `matchMedia`, History, `FileReader`, Blob, `MutationObserver`-free DOM building.

Charts are hand-built SVG. Icons are hand-drawn inline SVG paths. Typography uses the
system font stack, which is why there are no font requests.

`package.json` exists only so Node treats `.js` files as ES modules when running the test
suite from the command line. It declares no dependencies, and the application itself never
touches it.

---

## Architecture

Three layers, with a strict dependency direction — views depend on domain modules, domain
modules depend on the store, and nothing depends on views.

```
views/  ──▶  domain modules  ──▶  store  ──▶  schema (validation)  ──▶  storage
 (DOM)      (pure selectors     (state +      (repair boundary)      (IndexedDB /
             + mutations)        pub-sub)                             localStorage)
```

**Pure selectors.** Filtering, totals, budget evaluation, recurring maths, goal progress
and analytics are pure functions of `state`. They contain no DOM code, which is why they
can be unit-tested directly and reused by several screens without duplication.

**One validation boundary.** Everything entering the application from outside — storage, a
JSON backup, a CSV file — passes through `normalizeState` in `js/schema.js`. Views never
defend against malformed records because malformed records cannot reach them.

**One DOM toolkit.** `js/ui.js` is the only module that builds DOM, and it never parses
HTML strings. There is no `innerHTML` anywhere in the codebase.

**Charts are decoupled from state.** `js/charts.js` takes plain data and returns DOM. It
imports nothing from the store, so a chart can be rendered from a test or from any view.

---

## Project structure

```
index.html            App shell, inline anti-flash theme script
serve.js              Zero-dependency static server for local development
package.json          Module type + test script only; no dependencies

css/
  tokens.css          Every colour, space, radius, duration and font token
  reset.css           Minimal reset, reduced-motion handling
  base.css            Element defaults, focus rings, tabular numerals
  layout.css          App shell, sidebar, topbar, page header, grids
  components.css      Buttons, cards, tables, forms, chips, dialogs, toasts
  charts.css          Chart primitives
  dashboard.css       Overview screen
  transactions.css    Ledger
  budgets.css         Budgets
  recurring.css       Recurring and subscriptions
  goals.css           Savings goals
  analytics.css       Analytics
  settings.css        Settings, import preview, onboarding
  utilities.css       Small single-purpose helpers
  responsive.css      All breakpoint behaviour, in one place

js/
  app.js              Boot sequence, routing, theme, error boundary
  config.js           Schema version, enums, defaults, navigation
  utils.js            Money, dates, text, numbers — all pure
  schema.js           Canonical state shape and the validation boundary
  migrations.js       Versioned schema upgrades
  storage.js          IndexedDB with localStorage and memory fallbacks
  store.js            State, subscriptions, debounced persistence
  router.js           Hash routing with query-string state
  ui.js               DOM toolkit, icons, dialogs, toasts, focus management
  charts.js           SVG charts with accessible equivalents
  forms.js            Modal create/edit forms
  transactions.js     Filtering, sorting, totals, CRUD
  budgets.js          Budget evaluation and CRUD
  recurring.js        Frequency maths, occurrences, mark-as-paid
  goals.js            Progress and contribution recommendations
  analytics.js        Time series, comparisons, rankings
  accounts.js         Account lookups and per-currency balances
  categories.js       Category lookups and presentation
  import-export.js    CSV parsing/serialising, JSON backup, validation
  demo.js             Seeded, realistic demo data
  views/              One module per screen, plus sidebar and onboarding

tests/
  index.html          Browser test runner
  run.js              Command-line test runner
  harness.js          Minimal describe/test/expect
  *.test.js           186 tests
```

---

## State model

```js
{
  schemaVersion: 3,
  transactions:  [{ id, type, title, amount, currency, categoryId, accountId,
                    date, notes, recurringId, createdAt, updatedAt }],
  categories:    [{ id, name, kind, color, icon }],
  accounts:      [{ id, name, type, currency, openingBalance }],
  budgets:       [{ id, categoryId, month, limit, createdAt, updatedAt }],
  recurringItems:[{ id, type, title, amount, currency, categoryId, accountId,
                    frequency, nextDate, active, lastPaidDate, notes,
                    createdAt, updatedAt }],
  goals:         [{ id, name, targetAmount, currentAmount, currency,
                    targetDate, createdAt, updatedAt }],
  preferences:   { currency, defaultAccountId, theme, monthStartDay, onboarded, displayName },
  ui:            { currentMonth, analyticsPeriod }
}
```

`type` is `income` or `expense`. `amount` is always positive; direction comes from `type`.
Dates are `YYYY-MM-DD` strings parsed in local time — never through `new Date('...')`,
which would parse as UTC and shift the day backwards west of Greenwich.

`frequency` is `weekly`, `monthly`, `quarterly` or `yearly`. Monthly equivalents are:
weekly → `amount × 52 ÷ 12`, monthly → `amount`, quarterly → `amount ÷ 3`,
yearly → `amount ÷ 12`.

---

## Storage strategy

IndexedDB is the primary store. If it is missing, blocked, or fails to open within two
seconds — private-browsing modes sometimes leave the request pending forever — Finora
falls back to localStorage, and finally to an in-memory store so the app still runs. When
running from memory, a persistent banner says so and recommends exporting a backup.

The whole state is written as a single record. The dataset is small, and one atomic record
removes an entire class of partial-write bugs. Writes are debounced.

**Everything read back is validated.** `normalizeState` assumes every field may be missing,
of the wrong type, duplicated or hostile. Its guiding rule is *repair rather than delete*:

| Problem | What happens |
|---|---|
| Corrupt JSON / unreadable store | Starts clean, explains why, points at Settings for restore |
| Record is not an object | Dropped, counted, reported |
| Amount is NaN, zero or absurd | Dropped, counted, reported |
| Negative transaction amount | Read as a positive expense |
| Duplicate ids | Later record gets a new id — never dropped |
| Invalid date | Falls back to the creation date, then to today |
| Missing category or account | Reassigned to a recovered placeholder, never deleted |
| Duplicate budget for a month | Merged, latest wins |
| Negative goal balance | Clamped to zero |
| Outdated schema | Migrated step by step |
| Newer schema | Passed through, not mangled |

Anything changed on load is reported in a toast with a "Details" dialog listing exactly
what was repaired or removed. Valid user data is never silently destroyed.

One deliberate safeguard worth naming: if preferences are lost but records survive,
`onboarded` defaults to **true**. Otherwise a corrupted preferences object would drop a
returning user onto the welcome screen with their recovered data hidden behind it, where a
single click on "Start with demo data" would destroy it.

---

## Privacy

Finora has no backend, no analytics, no telemetry and no third-party requests. Your
financial data never leaves your browser. Open the network tab: after the initial page
load, it stays empty.

The display name asked for on first run is the same story: a local display preference,
not an account. There is no login, no password, no email, and the name is never sent
anywhere — it is stored in the same local record as everything else and only used to
personalise greetings and the sidebar.

The flip side is that clearing your browser data deletes everything, name included.
Export a JSON backup from **Settings → Data** if the data matters to you.

---

## Security

Imported files and persisted browser data are both treated as untrusted input.

- **No `innerHTML`, anywhere.** All DOM is built with `createElement` and `textContent`,
  through a single toolkit module. `ui.js` throws if asked to render raw HTML. There is no
  HTML-parsing path for hostile data to travel down.
- **No `eval`, no `Function` constructor, no inline event handlers.** The one inline
  `<script>` in `index.html` is the anti-flash theme reader, which touches only
  `localStorage` and `documentElement.dataset`.
- **Search never compiles user input into a RegExp.** Matching is normalised substring
  comparison, so there is no pattern injection and no catastrophic backtracking. A search
  for `.*` finds transactions containing the literal characters, not everything.
- **Text is bounded and sanitised at the boundary.** Control characters are stripped;
  titles and notes are length-capped; amounts are clamped to a sane maximum so one bad
  import row cannot distort every chart.
- **No secrets, no credentials, no keys.** There is nothing to leak, because there is
  nothing to authenticate against.

---

## Responsive behaviour

Verified with no horizontal overflow on every route at 1440, 1280, 1024, 768, 430, 390 and
360px.

**Desktop (> 1024px)** — persistent sidebar, multi-column dashboard, and a real `<table>`
for the ledger, since tabular data deserves table semantics.

**Tablet (≤ 1024px)** — the sidebar becomes an overlay drawer with a scrim, focus moves
into it while open, and Escape closes it. Grids collapse to fewer columns.

**Mobile (≤ 720px)** — deliberately a different design, not a scaled-down desktop:

- Bottom tab bar replaces the sidebar entirely; the drawer is switched off.
- The ledger becomes a day-grouped list with running daily totals. A seven-column table on
  a phone is either unreadable or needs sideways scrolling, so it is not used.
- Filters move into a sheet; every control moves with them, including the date inputs,
  whose intrinsic width alone exceeds half a 360px screen.
- Dialogs become bottom sheets with safe-area padding.
- Touch targets grow to 40–44px; inputs use 16px text to stop iOS zooming on focus.
- Charts are rendered at a smaller viewBox with fewer months.

**≤ 380px** — KPI tiles and goal statistics go to a single column, header actions stack.
Goals remain readable at 360px.

---

## Accessibility

- Semantic HTML throughout: `<main>`, `<nav>`, `<header>`, `<table>` with `<caption>` and
  `scope`, real `<label>`s, real `<a>` elements for navigation.
- Visible focus rings on every interactive element, never suppressed.
- Modal dialogs use `role="dialog"`, `aria-modal`, `aria-labelledby`, trap Tab in both
  directions, close on Escape, and restore focus to whatever opened them.
- All icon-only buttons carry `aria-label`. Toggles are `role="switch"` with `aria-checked`.
- Sortable columns expose `aria-sort`; the active sort is announced, not just arrowed.
- Progress bars are `role="progressbar"` with a spoken label containing the real figures.
- **Charts are never the only source of information.** Every chart ships a visually hidden
  data table with the exact numbers plus a written summary, because a screen reader cannot
  read a `<path>`.
- Budget states are conveyed by label, chip and colour together — never colour alone.
- A live region announces saves, deletions, undo, imports and theme changes.
- `prefers-reduced-motion: reduce` disables all animation and transitions.
- Skip link to main content.
- Contrast was measured with the WCAG formula against the actual computed tokens: every
  text pair clears **4.5:1** in both themes (lowest is 4.41 → raised to 5.24 during QA).

This has not been through a formal WCAG audit, so no compliance level is claimed. The
above describes what was implemented and measured.

---

## Running locally

Finora must be served over HTTP — ES modules are blocked on `file://`.

```bash
node serve.js
```

Then open <http://localhost:8123>.

Any static server works just as well:

```bash
npx serve .
```

```bash
python -m http.server 8000
```

---

## Tests

186 tests covering transaction calculations, monthly totals, budget evaluation and
thresholds, savings rate, recurring monthly equivalents, occurrence generation, upcoming
payments, mark-as-paid idempotency, goal progress and contribution recommendations,
filtering, sorting, search (including that regex metacharacters stay literal), currency
formatting, storage normalisation and repair, migrations, CSV parsing and import
validation, JSON backup round-trips, routing, and date utilities.

From the command line:

```bash
node tests/run.js
```

In the browser, open <http://localhost:8123/tests/>.

Both runners execute the same test files.

---

## Limitations

- **No currency conversion.** Finora ships no exchange rates, because a rate baked into a
  static file is wrong the day after it is written. Totals are computed per currency and
  never added together; where other currencies exist, the UI says so explicitly rather
  than quietly excluding them.
- **No transfers between accounts.** The data model is income and expenses only, so moving
  money between your own accounts cannot be recorded without distorting both the balance
  and the savings rate. The demo data deliberately contains no transfers rather than
  pretending otherwise.
- **Single device, single browser.** No sync. Moving to another browser means exporting and
  importing a JSON backup.
- **No bank connectivity.** Transactions are entered by hand or imported from CSV.
- **English only.** The interface is not translated.
- **No recurring end dates.** A recurring item runs until paused or deleted.
- **CSV import is capped** at 5,000 rows per file.
- **Not audited for WCAG conformance** — see [Accessibility](#accessibility).

---

## Future improvements

- Account transfers as a first-class transaction type.
- Optional, user-supplied exchange rates for multi-currency totals.
- Recurring items with an end date or a fixed number of occurrences.
- Custom categories and accounts managed from Settings.
- Encrypted export, for backups that end up in cloud storage.
- Per-category budget rollover between months.
- Keyboard shortcuts for the common actions.
- Interface translations, starting with Azerbaijani.

---

## AI-Assisted Development

**This project was built with AI assistance. It was not hand-coded from scratch by the
author, and this section exists so nobody has to guess.**

Three tools were used:

- **ChatGPT** — early product thinking, feature scoping and refining the written
  specification before any code existed.
- **Google Stitch** — generated the visual direction: screen concepts, layout structure and
  an initial design language for both desktop and mobile.
- **Claude Code** — audited the Stitch exports, then wrote the implementation: the CSS
  design system, the application architecture, all JavaScript modules, the test suite and
  this README.

### What the author did

- **Product direction** — decided what Finora is, and what it deliberately is not.
- **Feature decisions** — chose the feature set, scope and priorities.
- **Visual direction** — set the aesthetic, and rejected outputs that missed it. The final
  colour system exists because the author rejected the generated blue-on-navy palette as
  looking machine-made and asked for something warmer and more human.
- **Prompt design** — wrote the detailed specifications that drove the work.
- **Testing and QA** — exercised the application and reported what was wrong.
- **Debugging direction** — decided which problems mattered and what to fix first.
- **Review and iteration** — read the output, pushed back, and asked for changes.
- **GitHub and deployment workflow** — repository, version control and hosting.
- **Learning HTML, CSS and JavaScript fundamentals** — this project is an active part of
  that, not a substitute for it.

### What the AI did

Wrote essentially all of the code. The architecture, the algorithms, the validation
layer, the accessibility implementation, the tests and the documentation were
AI-generated, then reviewed and iterated on with the author.

This is **AI-assisted development** — vibe coding — and calling it anything else would be
dishonest. The author's contribution is real and substantial: direction, judgement,
taste, testing and the decision-making that shaped every part of it. But the typing was
done by a machine.

---

## License

MIT. See [LICENSE](LICENSE).

---

## Author

**Allahverdi Hasanov**
allahverdihesenov42@gmail.com
