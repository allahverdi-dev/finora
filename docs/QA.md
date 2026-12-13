# Verification

Run `npm test` for domain, import/export, migration and encrypted-backup checks.

Before release:
- Test every screen at desktop and mobile widths, in light and dark modes, using only synthetic finance records.
- Test offline reload after service-worker installation, cache updates and backup/restore.
- Test keyboard navigation, accessible names, focus, contrast and zoom.
- Test CSV mapping, ambiguous dates, large imports, FX balances and debt records.
- Verify wrong-password and tampered-backup rejection; never use real user data.
- Verify migration from existing v1–v4 snapshots and test recovery paths.
- Confirm limitations in README and roadmap; independent security and physical device review remain required.

Automated tests are not a formal accessibility or security certification.

The Chromium smoke test covers desktop routes, account creation and transfer persistence, mobile viewport checks and offline reload. Install the test-only tooling with `npm install --no-save --package-lock=false playwright@1.56.1`, then `npx playwright install chromium` and `npm run test:browser`. This does not add runtime dependencies. Check CI for actual results.
