# Muhammad Anas — Full-stack portfolio (v2)

A responsive MERN portfolio with an administration dashboard, MongoDB contact inbox and durable Nodemailer email notifications. This version preserves the supplied profile, education, experience, project names, technologies and public links. Project cover art is intentionally local and abstract, not a claimed screenshot of a live product.

## Highlights

- **Portfolio:** responsive light/dark themes, accessible navigation and forms, project links, editable profile, local project selection when the API is unavailable.
- **Admin:** authenticated dashboard, project create/edit/delete, featured and display-order controls, profile management, paginated contact inbox, read/unread state, email retry and message deletion.
- **Email:** contact inquiries are saved first, then emailed to a single configured owner inbox through authenticated, encrypted SMTP. Each message carries a reply-to address for the visitor. Temporary delivery failures are retried automatically; permanent failures remain visible in the dashboard.
- **Security:** server-validated inputs, password hashing, signed HttpOnly session cookies backed by revocable MongoDB sessions, CSRF origin validation, rate limits, safe URL protocols, restricted browser content policy, no client-side secrets, and sanitized API errors.
- **Quality:** TypeScript, locked dependencies, automated backend tests, real database/SMTP integration tests, Playwright tests and automated accessibility checks.

## Quick start

Use **Node.js 22 LTS** (minimum Node.js 20.19), npm, and either local MongoDB or a MongoDB Atlas database.

1. Extract the ZIP and open the top-level folder in VS Code / a terminal.
2. Install the exact dependency versions:

   ```bash
   npm run setup
   ```

3. Copy the example environment files.

   Windows PowerShell:

   ```powershell
   Copy-Item server/.env.example server/.env
   Copy-Item client/.env.example client/.env
   ```

   macOS/Linux:

   ```bash
   cp server/.env.example server/.env
   cp client/.env.example client/.env
   ```

4. Edit `server/.env`. Set a valid `MONGODB_URI`, your own `ADMIN_EMAIL`, a unique `ADMIN_PASSWORD` of at least 12 characters, and a real random `JWT_SECRET`. Generate the secret with:

   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```

   Never use the example JWT secret or admin password. Never commit `.env`.

5. Create the initial admin, projects and profile:

   ```bash
   npm run seed
   ```

   Seeding is safe to run again: existing project/profile edits and the existing admin password are not overwritten. It restores missing default projects, so do not rerun it simply to start the application. To intentionally reset the admin password, edit `ADMIN_PASSWORD` in the server environment and run:

   ```bash
   cd server
   npm run seed -- --reset-password
   ```

   This invalidates that administrator's existing sessions. Remove the seed password from the runtime environment after creating the account if it is no longer needed.

6. Start development in two terminals, from the top-level folder:

   ```bash
   npm run dev:server
   ```

   ```bash
   npm run dev:client
   ```

   - Portfolio: http://localhost:5173
   - Admin: http://localhost:5173/admin/login
   - API health: http://localhost:4000/api/health

   Use the same hostname throughout (`localhost`, not a mix of `localhost` and `127.0.0.1`). Vite proxies `/api` to the backend automatically. Leave `client/.env`'s `VITE_API_URL` empty for the normal development/same-origin setup.

### Upgrading an existing copy

If you already have the previous portfolio running, back up your database first. Keep the existing `MONGODB_URI` and copy missing variables from the new `.env.example`; do not overwrite your real secrets. Existing projects, messages and profiles are supported. The new login design deliberately invalidates old client-stored tokens, so sign in again. Existing contact messages without mail metadata appear as **Inbox only** and can be queued manually after SMTP is enabled. The fixed eight-hour session lifetime replaces the previous variable expiry setting.

## Connect real email (Nodemailer)

The public contact form always saves valid inquiries in MongoDB, even if notifications are disabled or the provider is temporarily unavailable. To receive actual email in your inbox, set up SMTP credentials from your chosen mail provider. Do **not** use a public frontend environment variable for a mail password.

Example `server/.env` settings for an authenticated SMTP provider using STARTTLS on port 587:

```dotenv
MAIL_ENABLED=true
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-verified-sender@example.com
SMTP_PASS=YOUR_PROVIDER_SMTP_CREDENTIAL
MAIL_FROM=your-verified-sender@example.com
MAIL_TO=your-personal-inbox@example.com
```

Use the actual host, port and authentication credentials your provider specifies. With Gmail, when eligible, use a provider-generated App Password rather than the ordinary account password. For implicit TLS on port 465, use `SMTP_SECURE=true`. For port 587, `SMTP_SECURE=false` still requires STARTTLS encryption; certificate validation is left enabled. `MAIL_FROM` must be a sender authorized by your provider. `MAIL_TO` is the private owner inbox. The visitor cannot choose the SMTP recipient or sender; their validated address is only used as Reply-To.

Restart the server, then run:

```bash
npm run check:mail
```

This verifies the connection and authentication but does not send an external email. Submit a test inquiry through the portfolio, open the admin inbox and check your receiving mailbox (including Spam). A status of **SMTP accepted** indicates that the provider accepted the message; it does not guarantee inbox placement.

### What happens on failure?

- Visitors receive confirmation only after successful persistence, not merely after clicking the button.
- The worker claims a queued notification atomically and attempts delivery. It retries temporary failures with increasing delays, up to five attempts. The original message remains in the admin inbox.
- When attempts are exhausted, **Email failed** appears. Fix the credentials/provider and choose **Queue email** in the inbox to retry.
- Existing messages saved while mail was disabled can also be queued manually after enabling it.
- A request reference prevents duplicate messages on retry during the same browser form session when UUID generation is available.
- SMTP is an at-least-once side effect. A crash after provider acceptance but before the database records acceptance may produce a duplicate notification; the inquiry record itself remains unique.

There is no automatic mail to the visitor, which prevents the form from becoming an arbitrary outbound email relay. The admin can use Reply, or reply to the received notification. The user's email and message are stored for the purpose of responding to the inquiry. Establish a suitable retention policy and delete messages no longer required.

## Deploy to production

### Recommended: one origin

Deploy both the React build and Express API together behind **HTTPS**, rather than relying on cross-site cookies. At the project root:

```bash
npm run setup
npm run build
npm start
```

Express automatically serves the built client at `/`, supports React Router deep links (including `/admin/login`), and serves the API at `/api`. Start from the root script so the server working directory is correct.

Configure the deployment's environment variables:

- `NODE_ENV=production`
- `MONGODB_URI`: dedicated, authenticated MongoDB deployment; configure backups and narrowly scoped access.
- `JWT_SECRET`: a unique random secret, at least 32 characters.
- `CLIENT_ORIGIN=https://your-real-domain.example`: exact allowed browser origin (comma-separated if necessary).
- `COOKIE_SECURE=true`, `COOKIE_SAME_SITE=lax`.
- `TRUST_PROXY_HOPS`: set only to the actual number of trusted ingress proxy hops; keep `0` for direct local use. Do not enable unrestricted proxy trust.
- `MAIL_ENABLED=true` plus SMTP provider configuration for email notifications.
- `PORT`: as required by the host.

Set the initial admin credentials temporarily and seed once, before publishing the portfolio. Configure SMTP for the intended mailbox and confirm actual mail receipt before launch.

A multi-stage `Dockerfile` is included for deployment using a managed external MongoDB instance. Build the image with `docker build -t anas-portfolio .`. Supply production environment variables through your deployment's secret store (not image layers). To seed using the built image, use its compiled command `node dist/seed.js` with the same database/admin settings. Run behind HTTPS ingress and configure health checks using `GET /api/health`. The included container configuration is a deployment starting point; hosting-specific ingress/secrets configuration is still required.

### Separate frontend and API

A separate host is possible, but a same-origin reverse proxy for `/api` is preferable. Set `VITE_API_URL` to the real API HTTPS origin only if making direct browser-to-API requests. Configure `CLIENT_ORIGIN` with the precise frontend origin. If truly cross-site, use `COOKIE_SECURE=true` and `COOKIE_SAME_SITE=none`; some browsers block third-party cookies even with these settings, so test the admin login on the intended browser and prefer a same-origin deployment. Configure your host's SPA rewrites for deep links.

### Production checklist

- Use HTTPS, real secret values, restricted database access and backups.
- Confirm allowed origins and exact reverse-proxy hop count.
- Confirm SMTP provider credentials, verified sender, recipient and delivery.
- Verify the project/social links and personal profile details reflect your real work.
- Replace abstract project covers with your own real screenshots if you want to show product UIs.
- For multiple server instances, use a shared rate-limit store at the ingress or app layer (the bundled in-process limiter is for a small, single-instance portfolio).
- Set up health monitoring, log monitoring, database backups, and alerts for failed email notifications.
- Review contact-data retention and periodically rotate credentials. Keep Node and npm dependencies maintained.

## Quality and testing

Run from the root:

```bash
npm run build
npm test
```

The default backend suite runs unit tests. The real MongoDB integration tests are skipped until `TEST_MONGODB_URI` is provided. Tests always create and remove a randomly named test database, never the application's existing database.

For a real MongoDB run (example, macOS/Linux):

```bash
TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm test
```

PowerShell:

```powershell
$env:TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017'
npm test
Remove-Item Env:TEST_MONGODB_URI
```

The optional local SMTP integration test uses an authenticated loopback TLS server, no external inbox, and an ephemeral test certificate. Set `TEST_SMTP_MODE=starttls` to test STARTTLS instead of the default implicit TLS mode. Create a short-lived certificate with OpenSSL and set `TEST_SMTP_CERT`, `TEST_SMTP_KEY` and `NODE_EXTRA_CA_CERTS` to the relevant local paths **before Node starts**. Only use a test certificate with the isolated test process; never add it to production trust settings.

```bash
mkdir -p /tmp/portfolio-test-tls
openssl req -x509 -newkey rsa:2048 -nodes \
  -keyout /tmp/portfolio-test-tls/key.pem \
  -out /tmp/portfolio-test-tls/cert.pem -days 2 \
  -subj '/CN=localhost' -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1'
TEST_MONGODB_URI=mongodb://127.0.0.1:27017 \
TEST_SMTP_CERT=/tmp/portfolio-test-tls/cert.pem \
TEST_SMTP_KEY=/tmp/portfolio-test-tls/key.pem \
NODE_EXTRA_CA_CERTS=/tmp/portfolio-test-tls/cert.pem npm test
```

Browser UI tests use mocked API responses so they can run without MongoDB or real mail credentials. Stop any development server using port 5173 first:

```bash
cd client
npx playwright install chromium
npm run test:e2e
```

Run dependency audits periodically:

```bash
npm --prefix client audit
npm --prefix server audit
```

See `QA-REPORT.md` for the verification completed with this release.

## API reference

All API responses use JSON. Authenticated endpoints require the signed HttpOnly admin cookie; no tokens are exposed to frontend JavaScript. State-changing browser requests must come from a configured origin.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | /api/health | MongoDB readiness |
| GET | /api/projects | Public projects in featured/display order |
| GET | /api/projects/:slug | Public project by slug |
| GET | /api/profile | Public profile |
| POST | /api/contact | Validate and persist contact inquiry |
| POST | /api/admin/login | Authenticate and establish session |
| GET | /api/admin/me | Verify active session |
| POST | /api/admin/logout | Revoke session and clear cookie |
| GET | /api/admin/projects | List all projects |
| POST | /api/admin/projects | Create project |
| GET | /api/admin/projects/:id | Load one project |
| PUT / PATCH | /api/admin/projects/:id | Replace / partially update project |
| DELETE | /api/admin/projects/:id | Delete project |
| PUT | /api/admin/profile | Update public profile |
| GET | /api/admin/messages?page=1&limit=20 | Paginated inbox + totals |
| PATCH | /api/admin/messages/:id/read | Set read/unread using `{ "read": true }` |
| POST | /api/admin/messages/:id/retry | Requeue eligible email notification |
| DELETE | /api/admin/messages/:id | Delete inquiry (not while actively sending) |

## Structure

```text
client/
  src/           Public views, admin screens, components, styles and HTTP client
  public/        Local favicon, pre-render theme script, robots policy
  tests/         Playwright UI and accessibility tests
server/
  src/           Express API, environment validation, schemas, auth and mail queue
  test/          Unit and MongoDB/SMTP integration tests
Dockerfile       Multi-stage production image
package.json     Convenient root commands
```

No live credentials, private keys, generated database files or node_modules are included. Deployment, actual provider delivery and any future edits still require their own launch verification.
