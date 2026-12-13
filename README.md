# Finora

**Understand where your money goes. Plan what comes next.**

Finora is a local-first personal finance dashboard for tracking income and expenses, managing budgets, following recurring payments, planning savings goals, and understanding monthly cashflow.

It is designed as a privacy-first browser application: there is no account system, no backend, no cloud database, and no financial data is sent to a server.

[Live Demo](https://allahverdi-dev.github.io/finora/) · [GitHub Repository](https://github.com/allahverdi-dev/finora)

---

## Preview

### Dashboard — Light

![Finora dashboard in light theme](docs/screenshots/dashboard-light.png)

### Dashboard — Dark

![Finora dashboard in dark theme](docs/screenshots/dashboard-dark.png)

### Mobile Dashboard

![Finora mobile dashboard](docs/screenshots/dashboard-mobile.png)

<details>
<summary><strong>More screens</strong></summary>

### Transactions

![Finora transactions screen](docs/screenshots/transactions.png)

### Budgets

![Finora budgets screen](docs/screenshots/budgets.png)

### Recurring Payments

![Finora recurring payments screen](docs/screenshots/recurring.png)

### Savings Goals

![Finora savings goals screen](docs/screenshots/goals.png)

</details>

---

## Table of Contents

- [Overview](#overview)
- [Features](#features)
- [First-Run Profile Setup](#first-run-profile-setup)
- [Technology](#technology)
- [Architecture](#architecture)
- [Project Structure](#project-structure)
- [State Model](#state-model)
- [Storage Strategy](#storage-strategy)
- [Data Validation and Recovery](#data-validation-and-recovery)
- [Privacy](#privacy)
- [Security](#security)
- [Responsive Design](#responsive-design)
- [Accessibility](#accessibility)
- [Running Locally](#running-locally)
- [Tests](#tests)
- [Deployment](#deployment)
- [Known Limitations](#known-limitations)
- [Future Improvements](#future-improvements)
- [AI-Assisted Development](#ai-assisted-development)
- [License](#license)
- [Author](#author)

---

## Development roadmap

See [ROADMAP.md](ROADMAP.md), [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md) and [CHANGELOG.md](CHANGELOG.md). This development branch is unreleased; see the roadmap for implementation status and remaining work.

## Overview

Finora is not a banking client, trading platform, crypto dashboard, or AI financial advisor.

It is a browser-based personal finance workspace focused on five practical questions:

1. How much came in this month?
2. Where did the money go?
3. Am I staying within my budgets?
4. What recurring costs are coming next?
5. Am I making progress toward my savings goals?

All financial figures shown in the interface are derived from the current application state instead of being stored as duplicated pre-computed totals.

---

## Features

### Financial Overview

The dashboard provides a monthly snapshot of the user's finances:

- Total balance
- Monthly income
- Monthly expenses
- Savings amount
- Savings rate
- Cashflow trend
- Spending by category
- Recent transactions
- Upcoming recurring payments
- Budget progress
- Lightweight financial health indicators

Changing the active month recalculates the relevant figures.

### Transactions

Finora supports full transaction management:

- Create transactions
- Edit transactions
- Delete transactions
- Undo deletion
- Search by title, notes, and category
- Filter by date
- Filter by category
- Filter by account
- Filter by income or expense
- Filter by recurring status
- Sort by description, category, date, or amount

Transaction filters and sorting are represented in navigation state so browser back/forward behaviour remains useful.

### Budgets

Monthly category budgets include:

- Allocated amount
- Amount spent
- Remaining amount
- Percentage used
- On-track state
- Approaching-limit state
- Over-budget state

Budget status is communicated using text and visual indicators rather than colour alone.

Finora also prevents duplicate budgets for the same category and month.

### Recurring Payments and Subscriptions

Recurring items can represent:

- Bills
- Subscriptions
- Recurring expenses
- Recurring income

Supported frequencies:

- Weekly
- Monthly
- Quarterly
- Yearly

Each recurring item includes a monthly-equivalent calculation so costs with different billing frequencies can be compared fairly.

Examples:

```text
weekly     → amount × 52 ÷ 12
monthly    → amount
quarterly  → amount ÷ 3
yearly     → amount ÷ 12
```

Recurring items can be:

- Created
- Edited
- Paused
- Resumed
- Deleted
- Marked as paid

Marking an occurrence as paid creates the matching transaction while protecting against duplicate creation.

### Upcoming Payments

Finora calculates recurring payments due in the next 30 days and surfaces them in the dashboard and recurring-payment experience.

### Savings Goals

Users can create goals with:

- Goal name
- Target amount
- Current amount
- Target date
- Progress percentage
- Remaining amount
- Suggested monthly contribution

Goals without a deadline are supported without inventing an artificial target date.

### Analytics

The analytics experience supports:

- Income over time
- Spending over time
- Cashflow
- Savings rate
- Category rankings
- Month-over-month comparisons
- Periods of 1M, 3M, 6M, and 1Y

Charts are rendered with SVG and are not the only representation of important financial information.

### Import and Export

Finora supports:

- JSON backup export
- JSON backup import
- CSV transaction export
- CSV transaction import

CSV imports are validated before being applied.

The preview flow checks issues such as:

- Invalid dates
- Invalid amounts
- Missing values
- Invalid transaction types
- Possible duplicates

Malformed rows are not silently committed.

### Multiple Currencies

Supported currencies include:

- USD
- EUR
- GBP
- AZN

Formatting uses `Intl.NumberFormat`.

Finora deliberately does not invent exchange rates. When values cannot be safely combined across currencies, they remain separate.

### Themes

Available appearance modes:

- System
- Light
- Dark

The selected preference is persisted locally.

An early theme bootstrap prevents an unnecessary flash of the wrong theme during startup.

---

## First-Run Profile Setup

Finora includes a small local profile experience.

When a new user opens the application for the first time, Finora asks only for a display name.

This is **not authentication** and does not create an online account.

The profile does not require:

- Email
- Password
- Surname
- Date of birth
- Financial credentials

The display name is stored locally in browser storage and is used to personalize the interface.

For example:

```text
Good morning, Alex
Good afternoon, Alex
Good evening, Alex
```

The greeting is based on the user's local browser time.

The sidebar avatar is generated from the name's initials.

Examples:

```text
Alex         → A
Alex Morgan  → AM
```

The display name can later be changed in:

```text
Settings → Profile
```

### Existing-user safety

The profile feature was introduced after Finora's original local storage schema.

Existing users with financial data but no display name are shown only the lightweight name step.

Their existing:

- Transactions
- Budgets
- Goals
- Accounts
- Categories
- Recurring items
- Preferences

are preserved.

Users are not sent through the full onboarding flow again.

---

## Technology

Finora intentionally keeps its stack small.

- HTML5
- CSS3
- Vanilla JavaScript
- ES modules
- IndexedDB
- localStorage fallback
- SVG charts
- Browser APIs
- Node.js only for the local server and test runner

### Zero runtime dependencies

The application uses:

- No React
- No Vue
- No Angular
- No Svelte
- No Tailwind
- No Bootstrap
- No jQuery
- No charting library
- No UI component library
- No web font dependency
- No backend SDK

There is no production build step.

The files served by GitHub Pages are the application files in the repository.

---

## Architecture

Finora separates UI, domain logic, application state, validation, and persistence.

```text
Views
  │
  ▼
Domain modules
  │
  ▼
Store
  │
  ▼
Schema / validation
  │
  ▼
Storage
```

More specifically:

```text
views/
   │
   ▼
transactions.js
budgets.js
recurring.js
goals.js
analytics.js
profile.js
   │
   ▼
store.js
   │
   ▼
schema.js
   │
   ▼
migrations.js
   │
   ▼
storage.js
```

### Domain logic

Important financial calculations are kept outside the DOM layer.

This includes logic for:

- Monthly totals
- Transaction filtering
- Transaction sorting
- Budget evaluation
- Savings calculations
- Recurring frequency maths
- Upcoming occurrences
- Goal progress
- Goal contribution recommendations
- Analytics
- Profile validation and initials

Keeping this logic separate makes it easier to test and reuse.

### Validation boundary

Data entering Finora from:

- IndexedDB
- localStorage
- JSON backups
- CSV imports

is treated as untrusted.

`js/schema.js` provides the canonical normalization boundary before data reaches the rest of the application.

### DOM construction

The application avoids raw HTML injection.

UI elements are created using DOM APIs such as:

```js
document.createElement();
textContent;
append();
```

There is no application path that requires inserting user-provided content through `innerHTML`.

### Charts

Charts are implemented with SVG.

Chart rendering is kept separate from the store so visualization code can consume plain data rather than owning financial state.

---

## Project Structure

```text
finora/
│
├── index.html
├── package.json
├── serve.js
├── README.md
├── LICENSE
│
├── assets/
│   └── favicon.svg
│
├── css/
│   ├── tokens.css
│   ├── reset.css
│   ├── base.css
│   ├── layout.css
│   ├── components.css
│   ├── charts.css
│   ├── dashboard.css
│   ├── transactions.css
│   ├── budgets.css
│   ├── recurring.css
│   ├── goals.css
│   ├── analytics.css
│   ├── settings.css
│   ├── utilities.css
│   └── responsive.css
│
├── js/
│   ├── app.js
│   ├── config.js
│   ├── utils.js
│   ├── profile.js
│   ├── schema.js
│   ├── migrations.js
│   ├── storage.js
│   ├── store.js
│   ├── router.js
│   ├── ui.js
│   ├── charts.js
│   ├── forms.js
│   ├── demo.js
│   ├── transactions.js
│   ├── budgets.js
│   ├── recurring.js
│   ├── goals.js
│   ├── analytics.js
│   ├── accounts.js
│   ├── categories.js
│   ├── import-export.js
│   │
│   └── views/
│       ├── sidebar.js
│       ├── dashboard.js
│       ├── transactions.js
│       ├── budgets.js
│       ├── recurring.js
│       ├── goals.js
│       ├── analytics.js
│       ├── settings.js
│       └── onboarding.js
│
├── docs/
│   └── screenshots/
│       ├── dashboard-light.png
│       ├── dashboard-dark.png
│       ├── dashboard-mobile.png
│       ├── transactions.png
│       ├── budgets.png
│       ├── recurring.png
│       └── goals.png
│
└── tests/
    ├── index.html
    ├── run.js
    ├── harness.js
    ├── domain.test.js
    ├── io.test.js
    ├── schema.test.js
    ├── profile.test.js
    └── utils.test.js
```

---

## State Model

This development branch uses schema version 5, adding transfers (including user-entered FX amounts), debt records, recurring anchor days and additional preferences. See [ROADMAP.md](ROADMAP.md) for remaining limitations.

A simplified representation:

```js
{
  schemaVersion: 3,

  transactions: [
    {
      id,
      type,
      title,
      amount,
      currency,
      categoryId,
      accountId,
      date,
      notes,
      recurringId,
      createdAt,
      updatedAt
    }
  ],

  categories: [
    {
      id,
      name,
      kind,
      color,
      icon
    }
  ],

  accounts: [
    {
      id,
      name,
      type,
      currency,
      openingBalance
    }
  ],

  budgets: [
    {
      id,
      categoryId,
      month,
      limit,
      createdAt,
      updatedAt
    }
  ],

  recurringItems: [
    {
      id,
      type,
      title,
      amount,
      currency,
      categoryId,
      accountId,
      frequency,
      nextDate,
      active,
      lastPaidDate,
      notes,
      createdAt,
      updatedAt
    }
  ],

  goals: [
    {
      id,
      name,
      targetAmount,
      currentAmount,
      currency,
      targetDate,
      createdAt,
      updatedAt
    }
  ],

  preferences: {
    displayName,
    currency,
    defaultAccountId,
    theme,
    monthStartDay,
    onboarded
  },

  ui: {
    currentMonth,
    analyticsPeriod
  }
}
```

Transaction amounts are stored as positive values.

Direction is represented by:

```text
income
expense
```

rather than relying on positive and negative numbers in the transaction model.

---

## Storage Strategy

Finora is local-first.

### Primary storage

IndexedDB is the primary persistence layer.

### Fallbacks

If IndexedDB is unavailable, blocked, or fails to initialize, Finora can fall back to:

```text
IndexedDB
   ↓
localStorage
   ↓
in-memory state
```

The in-memory fallback allows the application to remain usable even when persistent browser storage cannot be accessed.

When persistence is unavailable, the interface warns the user instead of pretending data is safely stored.

### Atomic application state

The application stores its state as a coherent record rather than spreading tightly related finance data across unrelated persistence paths.

This keeps migrations and recovery easier to reason about.

---

## Data Validation and Recovery

Persisted data is never blindly trusted.

Normalization handles cases such as:

| Problem                  | Behaviour                                           |
| ------------------------ | --------------------------------------------------- |
| Corrupt stored data      | Recover safely instead of crashing                  |
| Malformed record         | Remove or repair the affected record                |
| Duplicate IDs            | Reissue identifiers                                 |
| Invalid numbers          | Reject or normalize according to the field          |
| Invalid dates            | Recover to a safe valid date where possible         |
| Missing account/category | Reassign to a recovered placeholder                 |
| Duplicate monthly budget | Normalize to one valid budget                       |
| Negative goal balance    | Clamp to a safe value                               |
| Older schema             | Run versioned migration                             |
| Missing display name     | Preserve finance data and request only a local name |
| Corrupt display name     | Sanitize or fall back safely                        |

Finora follows a repair-first philosophy where doing so is safe.

Valid financial records should not be silently destroyed because an unrelated field is malformed.

### Schema migrations

Versioned migrations are handled in:

```text
js/migrations.js
```

The profile update introduced:

```text
schema v2 → schema v3
```

The migration adds the local display-name capability without resetting financial history.

---

## Privacy

Finora is designed so personal finance data stays in the browser.

The application has:

- No backend
- No user-account server
- No analytics service
- No telemetry
- No banking integration
- No advertising SDK
- No cloud database

The local display name used for personalization also stays in browser storage.

Finora does not need a password because there is no remote Finora account to authenticate against.

### Important local-first trade-off

Local-first storage also means the browser is responsible for the data.

Clearing site data can remove:

- Transactions
- Budgets
- Goals
- Recurring items
- Preferences
- Local profile information

Users should export a JSON backup if their local data matters.

---

## Security

Finora treats browser storage and imported files as untrusted input.

### No raw user HTML

User-controlled values are rendered using safe text APIs.

### No dynamic code execution

The application does not use:

- `eval`
- `Function` constructor
- inline user-defined JavaScript
- executable imported content

### Safe search

Search uses normalized text matching.

User input is not compiled into a raw regular expression.

A search such as:

```text
.*
```

is treated as literal text rather than executable pattern syntax.

### Bounded text and numbers

Imported and persisted values are normalized to reduce the risk of malformed input affecting layout or calculations.

### No application secrets

Finora contains no:

- API keys
- access tokens
- user passwords
- bank credentials

because it does not depend on authenticated external services.

---

## Responsive Design

Finora has been checked at:

```text
1440px
1280px
1024px
768px
430px
390px
360px
```

with no intended horizontal page overflow.

### Desktop

Desktop uses:

- Persistent sidebar
- Multi-column dashboard
- Financial summary panels
- Full transaction table
- Rich analytics layouts

### Tablet

At tablet widths:

- Navigation becomes more compact
- Sidebar behaviour changes
- Multi-column layouts reduce their column count
- Controls reorganize to preserve readable spacing

### Mobile

Mobile is intentionally not just a scaled-down desktop layout.

It uses:

- Bottom navigation
- Day-grouped transaction rows
- Touch-friendly controls
- Mobile filter sheets
- Bottom-sheet dialogs
- Simplified chart presentation
- Responsive budget cards
- Mobile-friendly goal layouts

At narrow widths, complex grids collapse to simpler vertical structures rather than introducing horizontal scrolling.

---

## Accessibility

Accessibility work includes:

- Semantic HTML
- Keyboard-operable navigation
- Visible focus styles
- Real form labels
- Accessible dialogs
- Focus trapping
- Escape-to-close behaviour
- Focus restoration
- Labelled icon buttons
- `aria-sort` for sortable tables
- Progress semantics
- Live-region announcements
- Reduced-motion support
- Skip link
- Non-colour-only budget status
- Accessible chart equivalents

Charts include equivalent textual/tabular information so financial values are not communicated through graphics alone.

Contrast was checked against the implemented light and dark design tokens.

Finora does **not** claim formal WCAG conformance because the project has not been through an independent accessibility audit.

---

## Running Locally

Finora uses ES modules, so it should be served over HTTP rather than opened directly through `file://`.

### Recommended

```bash
node serve.js
```

Then open:

```text
http://localhost:8123
```

### Other static servers

Any normal static server also works.

For example:

```bash
npx serve .
```

or:

```bash
python -m http.server 8000
```

---

## Tests

Finora currently has:

```text
228 passing / 0 failing (previous documented baseline; rerun the suite for this branch)
```

The suite covers areas including:

- Transaction calculations
- Monthly totals
- Income/expense behaviour
- Budget calculations
- Budget thresholds
- Savings rate
- Recurring monthly equivalents
- Recurring occurrence generation
- Upcoming-payment calculations
- Mark-as-paid idempotency
- Goal progress
- Suggested goal contributions
- Transaction filtering
- Transaction sorting
- Search
- Currency formatting
- Date utilities
- State normalization
- Schema migration
- Corrupt-state recovery
- CSV parsing
- CSV validation
- JSON backup round trips
- Routing
- Display-name validation
- Unicode names
- Display-name migration
- Existing-user data preservation
- Demo initialization with a local profile
- Empty initialization with a local profile
- Greeting generation
- Avatar initials
- Profile persistence

### Run tests in Node

```bash
node tests/run.js
```

### Run tests in the browser

Start the server:

```bash
node serve.js
```

Then open:

```text
http://localhost:8123/tests/
```

Both runners use the same underlying test modules.

---

## Deployment

The project is deployed as a static site through GitHub Pages.

Live version:

https://allahverdi-dev.github.io/finora/

Because Finora has no backend and no production build step, deployment is intentionally simple.

The `main` branch is served directly as a static application.

---

## Known Limitations

Finora is intentionally scoped as a local-first personal finance application.

Current limitations include:

### No cloud sync

Data belongs to the current browser profile and device.

There is no automatic synchronization between computers or phones.

### No bank integration

Transactions are entered or imported manually.

Finora does not connect to banks or card providers.

### No currency conversion

Multiple currencies can be represented and formatted, but Finora does not fetch exchange rates.

Totals are not silently converted using invented or stale rates.

### Transfer limitations

Transfers are recorded separately from income and expense transactions. For currency exchange, enter both actual amounts; Finora does not fetch rates. JSON backups retain transfers and debts; transaction CSV exports do not include them.

### Localization beta

English is the complete interface. Azerbaijani, Turkish and Russian translate navigation and selected controls; other strings fall back to English.

### Recurring schedule limitations

Optional end dates are supported. Custom intervals, missed payment reconciliation and reliable background notifications remain future work.

### Local data can be cleared

Removing browser site data removes Finora's stored state unless the user has exported a backup.

---

## Future Improvements

Potential future work includes:

- Dedicated transfer transaction type
- Recurring-payment end dates
- Better CSV column mapping
- Additional backup tools
- More advanced analytics
- Custom categories
- More account types
- Optional PWA/offline shell
- Localization
- Additional accessibility testing
- More detailed financial-period configuration
- Improved large-dataset performance
- Optional user-controlled encrypted backup workflow

Future features should preserve Finora's core principles:

- Privacy
- Financial correctness
- Simplicity
- Local ownership of data
- No invented financial information

---

## AI-Assisted Development

Finora was created through an **AI-assisted / vibe-coding workflow**.

Tools used during the project include:

- ChatGPT
- Google Stitch
- Claude Code

AI assistance was used for areas such as:

- Product planning
- UX exploration
- Design-system direction
- Architecture discussion
- Code generation
- Refactoring
- Test generation
- Debugging
- QA planning
- Documentation

The human role in the project included:

- Choosing the product direction
- Defining feature requirements
- Reviewing generated designs
- Rejecting unsuitable design patterns
- Deciding the visual direction
- Prompt design and iteration
- Testing the application
- Reviewing behaviour across screen sizes
- Identifying product issues
- Directing fixes
- Reviewing QA results
- Managing GitHub and deployment
- Learning and applying HTML, CSS, JavaScript, and Git fundamentals throughout the process

This project is intentionally presented as AI-assisted work rather than claiming that every line was written manually without tooling.

The goal is to use AI as a development tool while still making deliberate product, UX, testing, and quality decisions.

---

## License

This project is licensed under the terms included in the repository's [LICENSE](LICENSE) file.

---

## Author

**Allahverdi Hasanov**

Vibe Coder / AI-Assisted Builder

GitHub: [@allahverdi-dev](https://github.com/allahverdi-dev)

---

If you are exploring the project, the best place to start is the [live demo](https://allahverdi-dev.github.io/finora/) and then the architecture and test sections above.
