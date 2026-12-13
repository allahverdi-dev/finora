# Finora roadmap

This is a development branch, not a released version.

## Implemented in the draft
- Account CRUD, archival, custom categories and transfers with actual source/destination currency amounts.
- Debt/receivable register with principal/interest payment posting, reversal and net worth by currency.
- Cashflow scenarios, calendar list, loan amortization estimator, emergency fund and explicit budget rollover.
- Recurring anchor days, optional end dates, 1–12 cycle intervals, unrecorded-payment reconciliation (90-day window) and annual rounding fix.
- Integer minor-unit aggregation for primary account balances, transaction totals, budget spending and period totals (persisted amounts are still decimal numbers).
- CSV formula hardening and custom column mapping/date order.
- PWA shell and encrypted backup import/export; user-initiated encrypted snapshot transfer between devices, not automatic sync.
- Optional in-app payment/backup reminders and beta AZ/TR/RU translations with English fallback.
- Community, security and contributor documentation.

## Remaining
- Advanced debt features (variable rates, fees, installments), recurring skips and reconciliation beyond the 90-day window.
- Complete translations and independent language review; more regional currencies and formats.
- Full minor-unit schema migration and large-dataset performance evaluation.
- Reliable background reminders, automated encrypted multi-device sync, and conflict handling.
- Cross-browser and physical-device testing, formal accessibility assessment and independent security audit.
- Real community feedback, releases and documentation improvements.

See [SYNC_DESIGN.md](docs/SYNC_DESIGN.md) for the proposed sync threat model. Publish only after QA and maintainer review.
