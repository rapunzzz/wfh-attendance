# Attendance portal

For the Docker demo, see the [root quick start](../README.md#quick-start-with-docker). The steps below are for frontend development with Vite.

Start the backend using the [setup guide](../backend/README.md), then run from `frontend/`:

```sh
npm ci
npm run dev
```

Open `http://localhost:5173/portal/sign-in`. With demo data, use `hr@example.test` or `employee1@example.test` and the **value** of `DEMO_PASSWORD` from the root `.env` (unless that account's password was changed).

- **HR:** `/portal/hr/employees` for employee management, `/portal/hr/attendance` for read-only monitoring and photo review.
- **Employee:** `/portal/self/attendance` for camera check-in/out, `/portal/self/history` for personal records and photos.

The browser keeps the access token in memory. Reloading the page or closing the tab requires signing in again. Camera access requires browser permission and a secure context (`localhost` in development, HTTPS on other devices). Check-out needs a new photo. Use synthetic data for demo submissions.

Vite proxies `/api` to `http://127.0.0.1:3000`. To change that target, copy `.env.example` to `.env` **inside `frontend/`** and set `GATEWAY_PROXY_TARGET`. For production, run `npm run build`, serve `dist/` with SPA fallback for `/portal/*`, and route `/api/*` to the Gateway on the same origin. Vite's proxy is for local development and preview.

### Quick check

1. Sign in as HR and create a test employee, then sign out.
2. Sign in as that employee, allow camera access, check in and check out with two different photos, and open the personal history. Confirm direct access to `/portal/hr/employees` is denied.
3. Sign in as HR again and open the new record under **Monitoring absensi** to check both photos.
