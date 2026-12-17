# Backend local setup

## 1. Install and configure

Use Node.js 24 LTS (24.15 or newer), npm, and OpenSSL 3 on `PATH`. Run from `backend/`:

```sh
npm ci
npm run setup:local
```

Setup creates repository-root `.env` and `.local/tls/` with generated secrets and certificates. If `.env` already exists, setup adds any missing Employee link keys without overwriting existing values. For an existing database, rerun `setup:local` and `db:migrate` before restarting the apps. Keep `.env`, the demo password, and private keys out of Git and shared logs.

## 2. Set up MySQL 8.4

**Docker Compose:** From the repository root, run `docker compose up -d --wait mysql`. The container publishes MySQL only to `127.0.0.1`, and its named volume survives `docker compose down`. Set `DB_PORT` in `.env` first if port 3306 is in use. The initial root password comes from `.env` when the volume is created; changing the file later does not rotate that password.

**Native MySQL:** Point `DB_HOST` and `DB_PORT` at a local development instance and set `DB_ADMIN_USER` and `DB_ADMIN_PASSWORD` to its administrator credentials. Leave `DB_ACCOUNT_HOST` at `localhost` for a native local server.

From `backend/`, run:

```sh
# With Compose, set DB_ACCOUNT_HOST=% in the root .env before bootstrap.
npm run db:bootstrap
npm run db:migrate
npm run db:seed
```

- **Bootstrap** creates `auth_db`, `employee_db`, and `attendance_db`, and grants each dedicated account access only to its own database. Use dedicated accounts; the script does not change existing passwords or revoke existing grants.
- **Migrate** applies the Auth and Employee migrations. `attendance_db` is provisioned but currently unused.
- **Seed** is optional and for local testing only. It creates `hr@example.test` (`HR_ADMIN`) and `employee1@example.test` / `employee2@example.test` (`EMPLOYEE`). Their initial password is the value assigned to `DEMO_PASSWORD` in `.env`. Repeating the seed does not reset existing passwords or employee status.

## 3. Start the services

In three separate terminals, each from `backend/`:

```sh
npm run start:employee
npm run start:auth
npm run start:gateway
```

The Gateway binds to `http://127.0.0.1:3000`; Auth and Employee bind to loopback TLS/TCP ports `3001` and `3002`. Stop with Ctrl+C. These defaults are for local testing. Use HTTPS at the public edge for any non-loopback deployment and keep the TCP services private. Non-loopback MySQL connections require `DB_TLS_CA` for server identity verification.

### Auth API

Open [Swagger UI](http://127.0.0.1:3000/api/docs) in development. Run login, then paste the returned `accessToken` into **Authorize** (without the `Bearer` prefix). Use a demo HR account to try Employee endpoints.

| Method | Route | Input | Success |
|---|---|---|---|
| POST | `/api/auth/login` | JSON `{ "email": "hr@example.test", "password": "<DEMO_PASSWORD>" }` | `200`: `accessToken`, `tokenType`, `expiresIn`, `user` |
| GET | `/api/auth/me` | `Authorization: Bearer <accessToken>` | `200`: `id`, `email`, `role`, `employeeId` |
| POST | `/api/auth/logout` | `Authorization: Bearer <accessToken>` | `204`: the session is revoked |
| POST | `/api/auth/change-password` | `Authorization: Bearer <accessToken>` and JSON `{ "currentPassword": "<current>", "newPassword": "<new>" }` | `204`: password changed and all sessions for the account revoked |

The new password must differ from the current password and be 12–256 characters long. Sign in again with the new password after a successful change. No `.env` or seed changes are needed.

Tokens last 15 minutes. Logout revokes the current session, so the same token returns `401` on `/api/auth/me` even before it expires.

### Employee API

All employee routes require `HR_ADMIN`.

| Method | Route | Purpose |
|---|---|---|
| GET | `/api/employees?page=1&limit=20` | List employees, including pending and inactive profiles |
| GET | `/api/employees/:id` | Read an employee profile |
| POST | `/api/employees` | Create a profile and an employee login using `initialPassword` (12–256 characters) |
| PATCH | `/api/employees/:id` | Update `fullName`, `department`, `position`, or `joinedAt` |
| DELETE | `/api/employees/:id` | Deactivate the employee and revoke their sessions |

Use a date in `YYYY-MM-DD` format. Employee numbers are normalized to uppercase and login emails to lowercase; neither can be changed by `PATCH`. If create returns `PROVISIONING_INCOMPLETE`, retry with the same number, email, and original password. If the profile is already active, a duplicate create returns `409`; use the list to check its status. If deactivate returns `DEACTIVATION_INCOMPLETE`, repeat the same request to finish syncing the Auth account. The profile stays inactive in the meantime.

## 4. Verify

```sh
npm run build:all
npm run typecheck
npm run lint
npm test
```

The Auth integration suite starts separate compiled processes and uses **real seeded, disposable MySQL databases**. It temporarily changes the demo employee's status and checks session persistence across service restarts. Build, migrate, and seed before running it, and point `DB_HOST`/`DB_PORT` at that test instance:

```powershell
$env:RUN_AUTH_INTEGRATION = '1'
npm run test:e2e
```

On POSIX shells, use `RUN_AUTH_INTEGRATION=1 npm run test:e2e`.
