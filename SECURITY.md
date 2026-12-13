# Security policy

Report suspected security issues privately via GitHub's private vulnerability reporting feature if enabled. Otherwise use the maintainer contact published on the GitHub profile to request a private channel. Do not post exploit details or financial records in public issues.

Provide the affected version, reproduction steps using synthetic data, impact and suggested remediation. A response time is not guaranteed.

Finora's browser-local data is not automatically encrypted; clearing site data may remove records. Backups can contain sensitive information and should be stored privately. Finora never needs bank credentials. We prioritize data loss, incorrect calculations, import/export security and application integrity.

## Encrypted backups
The draft uses Web Crypto AES-256-GCM with PBKDF2-SHA256, random salts and nonces. Passwords are not stored. It protects exported files, not the live browser database. Forgotten passwords cannot be recovered. This implementation has automated checks but has not been independently audited. Do not treat this document as a security certification.
