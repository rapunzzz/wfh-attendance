import type { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialAuth1760000000000 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`CREATE TABLE IF NOT EXISTS users (
      id CHAR(36) PRIMARY KEY,
      employee_id CHAR(36) NULL UNIQUE,
      email VARCHAR(254) NOT NULL UNIQUE,
      password_hash VARCHAR(512) NOT NULL,
      role ENUM('HR_ADMIN', 'EMPLOYEE') NOT NULL,
      is_active BOOLEAN NOT NULL DEFAULT FALSE,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      CONSTRAINT ck_user_role_link CHECK ((role = 'EMPLOYEE') = (employee_id IS NOT NULL))
    ) ENGINE=InnoDB`);
    await db.query(`CREATE TABLE IF NOT EXISTS sessions (
      id CHAR(36) PRIMARY KEY,
      user_id CHAR(36) NOT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      expires_at DATETIME(3) NOT NULL,
      revoked_at DATETIME(3) NULL,
      INDEX ix_session_user (user_id),
      INDEX ix_session_expiry (expires_at),
      CONSTRAINT fk_session_user FOREIGN KEY (user_id) REFERENCES users(id)
    ) ENGINE=InnoDB`);
    await db.query(`CREATE TABLE IF NOT EXISTS auth_audit (
      id CHAR(36) PRIMARY KEY,
      occurred_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      actor_id CHAR(36) NULL,
      correlation_id CHAR(36) NOT NULL,
      action ENUM('LOGIN', 'LOGOUT') NOT NULL,
      outcome ENUM('SUCCESS', 'REJECTED', 'UNAVAILABLE') NOT NULL
    ) ENGINE=InnoDB`);
  }

  async down(): Promise<void> {
    throw new Error('This migration contains account and session data; rollback requires a reviewed plan');
  }
}
