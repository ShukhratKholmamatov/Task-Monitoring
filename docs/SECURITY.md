# Security

The team is small; the data may be sensitive. Security is not reduced because of team size.

| Area | Implementation |
|---|---|
| Passwords | Argon2 (PBKDF2 fallback for verification), min length 10, common/numeric/similarity validators |
| Sessions | Server-side DB sessions, cookie `tracking_session` HttpOnly, SameSite=Lax, Secure in production, 12 h sliding expiry; `UserSession` registry lets users revoke sessions, password change revokes others |
| CSRF | Django CSRF; SPA sends `X-CSRFToken` from `tracking_csrftoken`; token rotated on login |
| Login abuse | Per-email and per-IP failure lockout (`LOGIN_MAX_ATTEMPTS`/`LOGIN_LOCKOUT_MINUTES`) + DRF anon throttle |
| 2FA | Optional TOTP (RFC 6238); disabling requires the password |
| Registration | None. Invitations only: random token, stored hashed, single use, expiring, revocable |
| Password reset | Hashed single-use expiring tokens; response never reveals whether an email exists; director can issue a link |
| Authorization | Server-side for every endpoint (see `PERMISSIONS.md`); 404 for invisible resources; search/notifications/calendar filtered |
| XSS | Rich text sanitized server-side with nh3 (allow-listed tags/attrs/URL schemes); React escapes everything else; CSP in nginx |
| SQL injection | ORM only, parameterized queries; ordering/filter fields are allow-listed |
| Uploads | Extension allow-list, magic-byte signature check, size limit (setting + hard cap), random storage names, optional ClamAV (rejects on detection, fails closed if configured but unavailable) |
| Downloads | Permission check per request, `DownloadEvent` + audit, `Content-Disposition`, `nosniff`, `sandbox` CSP, `private, no-store`; nginx serves files only through an `internal` X-Accel location — no public URLs |
| Previews | Rendered in the browser from authenticated blobs; nothing sent to external services |
| Audit | `AuditEvent` (append-only model: updates/deletes raise) for logins, failed logins, account changes, invitations, task create/update/status/deadline/approve/archive/permissions, document upload/download/approval/permissions, report exports, settings changes, 2FA, session revocation. No secrets or document contents are logged |
| Transport | HTTPS only in nginx (HTTP redirects), HSTS, secure cookies, `SECURE_PROXY_SSL_HEADER` behind proxy |
| Headers | `X-Frame-Options SAMEORIGIN`, `Referrer-Policy same-origin`, `nosniff`, CSP |
| Secrets | Only from environment (`.env`, never committed). Production refuses to start without `DJANGO_SECRET_KEY` |
| Telegram | Off by default; single-use hashed link codes; webhook validated with the secret token header; no documents sent; task titles only if the director enables it and never for restricted tasks; links require normal login |
| Third parties | No analytics, CDNs or external fonts (Inter is bundled) |

## Hardening options
- Restrict access to the private network or VPN; expose only 443.
- For DB-level audit immutability, run the app with a role that has only `INSERT, SELECT` on `core_auditevent`.
- Keep `backups/` on a separate disk/host readable only by administrators.

## Verified
Automated tests cover login/lockout, invitations, CSRF-free API client paths, permission matrices, restricted
documents (UI + API), search leakage, upload type rejection and duplicate decisions (409). See `TESTING.md`.
