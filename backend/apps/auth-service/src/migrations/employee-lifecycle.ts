import type { MigrationInterface, QueryRunner } from 'typeorm';

export class EmployeeLifecycle1760000000001 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`CREATE TABLE IF NOT EXISTS employee_account_lifecycle (
      employee_id CHAR(36) PRIMARY KEY,
      disabled BOOLEAN NOT NULL DEFAULT FALSE
    ) ENGINE=InnoDB`);
  }

  async down(): Promise<void> {
    throw new Error('Rollback requires a reviewed plan');
  }
}
