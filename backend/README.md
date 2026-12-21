# Backend local setup

For the full application in Docker, follow the [root quick start](../README.md#quick-start-with-docker). The steps below are for running the backend directly with Node.js and a native MySQL instance.

## 1. Install and configure

Use Node.js 24 LTS (24.15 or newer), npm, and OpenSSL 3 on `PATH`. Run from `backend/`:

```sh
npm ci
npm run setup:local
```

Setup creates repository-root `.env` and `.local/tls/` with generated secrets and certificates. If `.env` already exists, setup adds missing internal link keys without overwriting existing values. For an existing database, rerun `setup:local` and `db:migrate` before restarting the apps. Keep `.env`, the demo password, and private keys out of Git and shared logs.

## 2. Set up MySQL 8.4

**Native MySQL:** Point `DB_HOST` and `DB_PORT` at a local development instance and set `DB_ADMIN_USER` and `DB_ADMIN_PASSWORD` to its administrator credentials. Leave `DB_ACCOUNT_HOST` at `localhost` for a native local server.

From `backend/`, run:

```sh
npm run db:bootstrap
npm run db:migrate
npm run db:seed
```

- **Bootstrap** creates `auth_db`, `employee_db`, and `attendance_db`, and grants each dedicated account access only to its own database. Use dedicated accounts; the script does not change existing passwords or revoke existing grants.
- **Migrate** applies the Auth, Employee, and Attendance migrations.
- **Seed** is optional and for local testing only. It creates `hr@example.test` (`HR_ADMIN`) and `employee1@example.test` / `employee2@example.test` (`EMPLOYEE`). Their initial password is the value assigned to `DEMO_PASSWORD` in `.env`. Repeating the seed does not reset existing passwords or employee status.

## 3. Start the services

In four separate terminals, each from `backend/`:

```sh
npm run start:employee
npm run start:auth
npm run start:attendance
npm run start:gateway
```

The Gateway binds to `http://127.0.0.1:3000`. Auth, Employee, and Attendance bind to loopback TLS/TCP ports `3001`–`3003`. Attendance also uses loopback HTTPS port `3004` for uploads. Stop with Ctrl+C. Keep service ports private and use HTTPS at the public edge for any non-loopback deployment. Non-loopback MySQL connections require `DB_TLS_CA` for server identity verification.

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
| GET | `/api/employees?page=1&limit=20` | List employees with `search`, `departmentId`, `positionId`, `status`, `sort`, and `direction` |
| GET | `/api/employees/:id` | Read an employee profile |
| POST | `/api/employees` | Create with `fullName`, `email`, `departmentId`, `positionId`, and `joinedAt`; returns `{ employee, temporaryPassword }` |
| PATCH | `/api/employees/:id` | Update `fullName`, `departmentId`, `positionId`, or `joinedAt` |
| DELETE | `/api/employees/:id` | Deactivate the employee and revoke their sessions |
| POST | `/api/employees/:id/access/activate` | Activate a pending or inactive employee and issue temporary credentials |
| POST | `/api/employees/:id/access/reset-password` | Issue temporary credentials for an active employee and revoke sessions |
| GET / POST / PATCH | `/api/employees/master/{departments,positions}` (append `/:id` for PATCH) | List, create, and update master records, including status |
| GET | `/api/employees/reports/overview` | Employment counts and department breakdown; optional `departmentId` |

Use a date in `YYYY-MM-DD` format. The employee service allocates `EMP-00001`-style numbers transactionally; existing numbers are preserved. Number and normalized email cannot be edited. Assignments must use an active department and a position belonging to it. Existing assignments remain when master records become inactive.

Run `npm run db:migrate` before restarting all services. The employee migration builds master records from existing assignments and adds a composite foreign key; the auth migration adds `must_change_password` with a false default for existing accounts. New credentials are returned only on issuance, never through list or detail. Protected routes reject temporary-password sessions until password change, which revokes the current session and requires sign-in again. If a create or credential response is lost, check the directory: activate a pending record or reset an active account. If deactivation is incomplete, retry from the profile. Coordinate frontend and backend deployment because the create and update payloads have changed.

### Attendance API

Log in as an active `EMPLOYEE` and use **Authorize** in Swagger. For check-in and check-out, attach a different JPEG or PNG (up to 5 MiB) in the multipart field `photo`. Use synthetic images when testing.

| Method | Route | Success |
|---|---|---|
| GET | `/api/attendances/me/today` | `200`: `NOT_CHECKED_IN`, `CHECKED_IN`, or `COMPLETED` |
| POST | `/api/attendances/check-in` | `201`: today's check-in and employee snapshot |
| POST | `/api/attendances/check-out` | `200`: today's completed attendance |

Attendance uses server timestamps in UTC and dates in `Asia/Jakarta`. Check-out needs a check-in on the same Jakarta date. If a request times out, check `/me/today` before retrying.

Photos are normalized to JPEG and stored in `.local/attendance-photos/` at the repository root, outside any public route. To change the folder, set `ATTENDANCE_UPLOAD_DIR` to an absolute path or a path relative to `backend/`. Back up this directory with `attendance_db` to preserve evidence. If a crash or database disconnect leaves a write's outcome unknown, the service keeps the file; verify it has no database reference before removing it.

### Attendance monitoring

Run `npm run db:migrate` before starting the updated Attendance Service. The `AttendanceRules1760000000001` migration adds schedule history and nullable per-record snapshots. HR can read and save the global WIB schedule with `GET` / `PUT /api/attendances/rules` (`{ "checkIn": "08:00", "checkOut": "17:00" }`). Changes take effect at the next Jakarta midnight. Check-in lateness counts whole seconds after five minutes of tolerance; checkout is informational. Legacy rows remain unscored. `GET /api/attendances/lateness` combines positive check-in durations per employee using the monitoring filters, before applying pagination.

| Method | Route | Access |
|---|---|---|
| GET | `/api/attendances` | HR: list submitted records, including those from inactive employees |
| GET | `/api/attendances/me/history` | Employee: list their own records |
| GET | `/api/attendances/:id` | HR or the record's owner: detail |
| GET | `/api/attendances/:id/evidence/:event` | HR or the record's owner: JPEG for `check-in` or `check-out` |

List and history return `{ items, page, limit, total }` and take `page` (default 1), `limit` (default 20, max 100), and inclusive `from`/`to` dates (`YYYY-MM-DD`, Jakarta time). The HR list also accepts `search` (employee number, name, or department), `department`, and `status` (`CHECKED_IN`, `COMPLETED`, or `INCOMPLETE`). A record with no check-out becomes `INCOMPLETE` after its Jakarta date ends.

Results use the employee snapshot from check-in. Photo bytes require a bearer token; responses are marked `private, no-store`. Missing photos and other employees' records return `404`. In Swagger, authorize as HR to list records and copy a record ID into the detail and evidence requests. For a quick access check, retry those requests as the owner and as a different employee.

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
