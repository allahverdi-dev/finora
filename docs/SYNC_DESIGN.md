# Optional encrypted device sync — design, not implementation

Current supported transfer: export a password-encrypted backup on one device, carry it using a storage provider you choose, and import on the other. Import replaces local state only after confirmation. There is no automatic merge.

## Proposed future design
- Opt-in, user-controlled storage endpoint; no default remote service, telemetry or bank credentials.
- Encrypt locally before upload; use authenticated encryption and independently reviewed key derivation and key recovery.
- Immutable encrypted snapshots, revision IDs, optimistic concurrency checks and explicit conflict resolution.
- Keep device-local backups and verify recovery before deleting old revisions.
- Treat server, network and imported snapshots as untrusted; bound envelope size, KDF parameters and schema versions.
- Prevent replay/rollback through authenticated revision metadata and locally remembered revisions. Document limits after device loss.
- Never store plaintext encryption passwords or send them to the sync provider.

## Release gates
Review the threat model, hosting/authentication and recovery design; test offline conflicts, account revocation, interrupted writes and rollback. Obtain independent security review before claiming secure synchronization. This document does not create a sync service.
