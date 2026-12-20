# Release QA report — Portfolio v2

**Verification date:** 20 December 2026

## Audit and changes

| Area | Original issue | Release change |
|---|---|---|
| Contact form | MongoDB storage only, no SMTP notification; form reset after async event could fail | Persist first, durable Nodemailer queue, retry/failure state, duplicate-request reference, preserved form on failure |
| Authentication | Token readable by JavaScript and separately stored; logout only removed client token | HttpOnly signed cookie, server-side revocable sessions, logout clears cookie and revokes session; protected editor and admin routes |
| Input handling | Zod errors effectively handled as generic server failures; raw errors potentially exposed; unrestricted link protocol | Safe validation errors, bounded data, JSON size limits and HTTP(S)-only links |
| Administration | No edit flow, incomplete profile integration and missing async error states | Project create/edit/delete, profile edit, pagination, read/unread, reply, explicit mail retry and deletion |
| Public data | Empty database response could incorrectly show default projects; profile edits had no effect | Empty API list is respected; public data is loaded from actual profile and project endpoints |
| UI | Third-party iframes may be blocked/unreliable; oversized typography and incomplete mobile states | Responsive editorial project cards with local abstract art, verified breakpoints, persistent theme, accessible form and menu controls |
| Deployment | Inconsistent cookie handling across deployments, no lockfiles or email instructions | Same-origin production server, updated environment example, locked dependencies, Dockerfile, README and automated tests |
| Dependency health | Audit identified known vulnerabilities in outdated dependencies | Updated affected React Router, Mongoose/MongoDB, Nodemailer and Zod dependencies; final full audits clean |

## Verification performed

| Verification | Result |
|---|---|
| Fresh ZIP extraction and locked dependency installation | Passed |
| Frontend production build | Passed |
| Backend TypeScript build | Passed |
| TypeScript check including backend test files | Passed |
| Backend tests with real MongoDB 7 and authenticated local SMTP server (implicit TLS and STARTTLS in separate runs) | 13 passed per run, 0 failures, 0 skipped |
| Playwright automated UI suite | 8 passed, 0 failures |
| Responsive widths | 320, 390, 768, 1024 and 1440 px; no document-level horizontal overflow in tested views |
| Light/dark modes | Theme switch and persistence tested |
| Automated WCAG A/AA checks with axe | No violations in the checked homepage themes, admin login and dashboard |
| Real-browser smoke test against built Express frontend + actual MongoDB | Contact saved and displayed in admin inbox; authenticated login, project creation/edit/deletion, profile editing, read state, logout, protected-route redirect and browser content policy check passed |
| SMTP transient failure | First local SMTP delivery intentionally refused in each encryption mode; stored inquiry remained available; retry succeeded and SMTP acceptance was recorded |
| Seed idempotency | Initial seed and subsequent seed completed; existing admin password not changed |
| Full npm audit (client and server, including development dependencies) | Zero known vulnerabilities reported at verification time |

The dependency audit is a snapshot of known disclosures, not proof that the system is immune to unknown security issues. Automated accessibility scans do not replace manual assistive-technology or end-user testing.

## Decisions and remaining launch verification

- Preserved the original identity, project details and live URLs. Replaced embedded live websites with local abstract artwork to avoid third-party loading, broken iframe restrictions and misleading screenshot placeholders. Live project links remain.
- No original source repository links were invented. Existing supplied live URLs/profile links were not independently verified online.
- No real SMTP credentials, database secrets or private keys were included. Live provider delivery remains to be verified using the owner's own credentials and actual receiving inbox.
- The bundled rate limit store is intended for a small single-instance deployment. Configure shared rate limiting when horizontally scaling.
- Email delivery can be duplicated after an unusual interruption between SMTP acceptance and the status write. Database inquiry creation is independently protected against retry duplicates. Actual inbox delivery depends on provider acceptance, sender authorization and spam filtering.
- Testing used Chromium, a disposable local MongoDB database and an isolated test SMTP server. Other browser engines, production hosting, the owner's SMTP provider and actual online project links have not been independently checked.
- The Dockerfile is included for deployment convenience; the Docker image itself was not built or deployed during this test session.
- Before public deployment, complete all checks in the README, including domain/TLS, credentials, database permissions/backups, sender authorization, error monitoring and final content review.

No temporary test database records, certificates, credentials or generated test artifacts are carried into the release archive.
