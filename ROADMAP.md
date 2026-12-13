# Finora roadmap

This roadmap describes planned work, not completed releases.

| Phase | Scope | Acceptance gate |
| --- | --- | --- |
| Financial core | Transfers, account lifecycle, categories, debt, recurring end dates, date and rounding correctness | Existing records preserved; balances reconcile |
| Smart planning | Forecast, calendar, scenario lab, net worth, rollover, emergency fund | Explicit assumptions, currency separation and no double counting |
| Mobile & privacy | PWA, offline reload, quick add, encrypted backups, recovery and print | Device QA; backup restore; no personal data leakage |
| Global edition | AZ/EN/TR/RU first, translation infrastructure, locale/currency formats | Locale and accessibility tests; no invented exchange rates |
| Community edition | Contributor docs, issue templates, releases, documentation, performance and accessibility | CI green; independent testing and real user feedback |
| Optional next | User-controlled encrypted sync | User demand, threat model, recovery design and security review |

## Draft status

This branch implements same-currency transfer CRUD, account create/edit/delete, custom category create/edit/delete, forecast/calendar/scenario view, recurring-date fixes, CSV formula protection, contributor documentation and offline shell groundwork, recurring end dates and password-encrypted backup import/export, loan repayment estimator, emergency fund planner and explicit budget rollover. It does not implement debt accounting, account archival, FX transfers, complete recurring lifecycle beyond end dates, net worth, localization, reliable background reminders, sync or a full browser/device QA matrix.

## Community

Use focused issues for actual user problems. Keep private financial information out of issues. Publish releases only after automated tests, migration checks, browser QA and maintainer review.
