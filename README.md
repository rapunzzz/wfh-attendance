# WFH Attendance

An Indonesian-language portal for remote attendance. Employees check in and out with separate camera photos. HR administrators manage accounts, set attendance rules in WIB, and review attendance records and photo evidence.

## Features

### Employee
- Sign in and check in or out using a separate camera photo for each event.
- See the countdown to scheduled check-out and review personal attendance history and photo evidence.
- Attendance dates and times are recorded by the server using Western Indonesia Time (WIB).

### HR administrator
- Create, update, activate, and deactivate employee accounts. Manage departments and job positions.
- Issue or reset temporary passwords that employees must change before accessing the portal.
- Set check-in and check-out schedules. Review check-in lateness after a five-minute grace period.
- Filter attendance records and view photo evidence. Submitted attendance records are read-only for HR.

## Choose how to run the app

- **Docker Compose (recommended for a quick demo):** Follow the [Docker quick start](#quick-start-with-docker) to run the frontend, backend services, and MySQL together.
- **Manual setup (without Docker):** Follow the [backend README](backend/README.md) first to configure MySQL and start the backend services, then follow the [frontend README](frontend/README.md) to start the React app with Vite.

## Quick start with Docker

**Requirements:** Docker Desktop running in Linux-container mode, or Docker Engine with Compose v2 and BuildKit. No host installation of Node.js, MySQL, or OpenSSL is needed.

From the repository root, run on the first setup:

```sh
docker compose run --build --rm --no-deps setup
docker compose up --build -d --wait
```

The first command generates local passwords and TLS certificates in `.local/docker/`. The stack then initializes MySQL, runs migrations, and seeds demo accounts. The first build can take several minutes.

Open **[http://localhost:8080](http://localhost:8080)** and retrieve the generated demo password:

```sh
docker compose run --rm --no-deps setup demo-password
```

| Role | Demo email |
| --- | --- |
| HR administrator | `hr@example.test` |
| Employee | `employee1@example.test` |
| Second employee | `employee2@example.test` |

The password is initially shared by these three local demo accounts. Rerunning setup does not reset it or overwrite an existing account password.

### Try it in five minutes

1. **As HR:** open **Karyawan** to review profiles and account actions. Open **Monitoring absensi → Aturan absensi** to set working hours. The check-in rule takes effect on the next WIB business day; a pending check-out target can already appear in today's open attendance widget.
2. **As an employee:** open **Absensi hari ini**, allow camera access, and submit separate photos for check-in and check-out. Use **Riwayat absensi** to review the evidence. The browser may require you to sign in again after a refresh.
3. **Back as HR:** filter **Monitoring absensi** and open the record. Check-in lateness is counted after a five-minute grace period; check-out has no lateness penalty.

Use `localhost` for the camera and use test photos when reviewing the project. Away from localhost, browsers require HTTPS to grant camera access.

### Stop or restart

```sh
docker compose down
docker compose up -d --wait
```

Regular `down` preserves the database and photo volumes. Use `docker compose down -v` only to intentionally erase both volumes. Keep `.local/docker/` while using the same database volume: it holds the password that MySQL was initialized with.

## Architecture

```text
Browser → Nginx / React → NestJS API Gateway
                              ├─ Auth Service       → auth_db
                              ├─ Employee Service   → employee_db
                              └─ Attendance Service → attendance_db + private photo volume
```

Nginx serves the built React app, handles direct SPA routes, and proxies `/api` on the same origin. The frontend is the only service published to the host, on loopback. Internal NestJS traffic and MySQL connections use TLS. Each database-owning service uses a separate account. The Compose setup is intended for local evaluation with demo accounts and locally generated certificates.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Docker cannot connect to its daemon | Start Docker Desktop and wait for Linux containers to be ready. |
| App does not become ready | Run `docker compose ps -a` and `docker compose logs db-init`. It is normal for `db-init` to exit with code 0 after setup. For a 503, inspect `docker compose logs gateway auth-service employee-service attendance-service`. |
| Port 8080 is busy | Set `WFH_HTTP_PORT=8081` in a local root `.env` file or export it in your shell, then run `docker compose up -d --wait` and open `http://localhost:8081`. |
| Camera does not open | Open `http://localhost:8080` (or your configured port) and allow camera access in browser site settings. |
