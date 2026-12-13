# Contributing to Finora

Finora is an MIT-licensed, local-first personal finance manager. Contributions should preserve privacy, data ownership, accessibility and financial correctness.

## Get started
1. Fork and clone your fork.
2. Run `node serve.js` and open http://localhost:8123.
3. Run `npm test` before and after changing code.
4. Create a focused branch and open a pull request describing behaviour, tests and screenshots for UI changes.

## Guidelines
- Preserve the dependency-free ES module architecture unless a documented decision changes it.
- Keep calculations in domain modules, not views.
- Never upload real financial records, credentials or private backups.
- Add regression tests and preserve older schemas.
- No telemetry, mandatory accounts or silent currency conversion.
- Test keyboard navigation, mobile layouts and both themes.

See [ROADMAP.md](ROADMAP.md), [SECURITY.md](SECURITY.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
