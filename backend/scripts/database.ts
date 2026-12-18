import { PasswordHasher } from '@nestjs/authentication';
import { createConnection } from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2/promise';
import { DataSource } from 'typeorm';
import { InitialAuth1760000000000 } from '../apps/auth-service/src/migrations/initial-auth.js';
import { InitialEmployee1760000000000 } from '../apps/employee-service/src/migrations/initial-employee.js';
import { EmployeeLifecycle1760000000001 } from '../apps/auth-service/src/migrations/employee-lifecycle.js';
import { EmployeeAudit1760000000001 } from '../apps/employee-service/src/migrations/employee-audit.js';
import { InitialAttendance1760000000000 } from '../apps/attendance-service/src/migrations/initial-attendance.js';
import { loadEnvironment } from '../libs/common/src/config.js';
import { databaseConnection, databaseCredentials, databaseOwners, dataSourceOptions } from '../libs/common/src/database.js';

loadEnvironment();

async function bootstrap() {
  const accounts = databaseOwners.map(databaseCredentials);
  if (new Set(accounts.map((account) => account.username)).size !== accounts.length) {
    throw new Error('Use distinct users for the three databases');
  }
  const accountHost = process.env.DB_ACCOUNT_HOST ?? 'localhost';
  if (!/^(localhost|127\.0\.0\.1|%)$/.test(accountHost)) throw new Error('Invalid DB_ACCOUNT_HOST');
  if (process.env.DB_ADMIN_PASSWORD === undefined) throw new Error('Set DB_ADMIN_PASSWORD for bootstrap');
  const admin = await createConnection({
    ...databaseConnection(),
    user: process.env.DB_ADMIN_USER ?? 'root', password: process.env.DB_ADMIN_PASSWORD,
    connectTimeout: 3000,
  });
  try {
    const [[mode]] = await admin.query<(RowDataPacket & { partial: number })[]>('SELECT @@partial_revokes AS partial');
    for (const { database, username, password } of accounts) {
      const grantee = `'${username}'@'${accountHost}'`;
      const grantDb = mode.partial ? database : database.replaceAll('_', '\\_');
      await admin.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`);
      await admin.query(`CREATE USER IF NOT EXISTS ${grantee} IDENTIFIED BY '${password}'`);
      await admin.query(`GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES ON \`${grantDb}\`.* TO ${grantee}`);
    }
  } finally {
    await admin.end();
  }
  for (const owner of databaseOwners) {
    const source = await new DataSource(dataSourceOptions(owner)).initialize();
    await source.destroy();
  }
  console.log('Verified connections to auth_db, employee_db, and attendance_db.');
}

async function migrate() {
  for (const [owner, migrations] of [
    ['AUTH', [InitialAuth1760000000000, EmployeeLifecycle1760000000001]],
    ['EMPLOYEE', [InitialEmployee1760000000000, EmployeeAudit1760000000001]],
    ['ATTENDANCE', [InitialAttendance1760000000000]],
  ] as const) {
    const source = await new DataSource({ ...dataSourceOptions(owner), migrations: [...migrations] }).initialize();
    try {
      // MySQL DDL commits implicitly; these migrations are safe to resume after partial execution.
      const applied = await source.runMigrations({ transaction: 'none' });
      console.log(`${owner}: ${applied.length} migration(s) applied`);
    } finally {
      await source.destroy();
    }
  }
}

async function seed() {
  if (process.env.NODE_ENV === 'production') throw new Error('Demo seeding is disabled in production');
  const password = process.env.DEMO_PASSWORD;
  if (!password || password.length < 12 || password.length > 256 || password.startsWith('replace-')) {
    throw new Error('Set DEMO_PASSWORD (12–256 characters) for synthetic accounts');
  }
  const employees = [
    { id: '50000000-0000-4000-8000-000000000001', account: '40000000-0000-4000-8000-000000000002', email: 'employee1@example.test', number: 'DEMO-001' },
    { id: '50000000-0000-4000-8000-000000000002', account: '40000000-0000-4000-8000-000000000003', email: 'employee2@example.test', number: 'DEMO-002' },
  ];
  const employeeDb = await new DataSource(dataSourceOptions('EMPLOYEE')).initialize();
  try {
    await employeeDb.transaction(async (tx) => {
      for (const [index, person] of employees.entries()) {
        const [existing] = await tx.query<{ id: string; email: string; employee_number: string }[]>(
          'SELECT id, email, employee_number FROM employees WHERE id = ?', [person.id],
        );
        if (existing) {
          if (existing.email !== person.email || existing.employee_number !== person.number) throw new Error('Demo employee ID conflicts with existing data');
          continue;
        }
        await tx.query(`INSERT INTO employees (id, employee_number, email, full_name, department, position, joined_at, employment_status)
          VALUES (?, ?, ?, ?, 'Demo', 'Demo Staff', '2025-01-01', 'ACTIVE')`,
        [person.id, person.number, person.email, `Demo Employee ${index + 1}`]);
      }
    });
  } finally {
    await employeeDb.destroy();
  }

  const authDb = await new DataSource(dataSourceOptions('AUTH')).initialize();
  try {
    const accounts = [{ account: '40000000-0000-4000-8000-000000000001', email: 'hr@example.test', id: null }, ...employees];
    const hasher = new PasswordHasher();
    for (const person of accounts) {
      const role = person.id ? 'EMPLOYEE' : 'HR_ADMIN';
      const [existing] = await authDb.query<{ email: string; role: string; employee_id: string | null }[]>(
        'SELECT email, role, employee_id FROM users WHERE id = ?', [person.account],
      );
      if (existing) {
        if (existing.email !== person.email || existing.role !== role || existing.employee_id !== person.id) throw new Error('Demo account ID conflicts with existing data');
        continue;
      }
      const hash = await hasher.hash(password);
      await authDb.query('INSERT INTO users (id, email, role, employee_id, password_hash, is_active) VALUES (?, ?, ?, ?, ?, TRUE)',
        [person.account, person.email, role, person.id, hash]);
    }
  } finally {
    await authDb.destroy();
  }
  console.log('Demo accounts are present: hr@example.test, employee1@example.test, employee2@example.test. Existing records and passwords were preserved.');
}

const command = process.argv[2];
try {
  if (command === 'bootstrap') await bootstrap();
  else if (command === 'migrate') await migrate();
  else if (command === 'seed') await seed();
  else throw new Error('Expected bootstrap, migrate, or seed');
} catch (error) {
  // Driver errors may contain SQL with credentials or password hashes.
  const cause = error as Error & { code?: string; driverError?: unknown; sql?: string };
  console.error(`Database ${command} failed: ${cause.driverError || cause.sql ? (cause.code ?? 'MySQL error') : cause.message}`);
  process.exitCode = 1;
}
