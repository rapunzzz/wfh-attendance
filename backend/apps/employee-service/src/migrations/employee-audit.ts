import type { MigrationInterface, QueryRunner } from 'typeorm';

export class EmployeeAudit1760000000001 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`CREATE TABLE IF NOT EXISTS employee_audit (
      id CHAR(36) PRIMARY KEY,
      employee_id CHAR(36) NOT NULL,
      actor_id CHAR(36) NOT NULL,
      correlation_id CHAR(36) NOT NULL,
      action ENUM('CREATE', 'ACTIVATE', 'UPDATE', 'DEACTIVATE') NOT NULL,
      occurred_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      INDEX ix_employee_audit_target (employee_id, occurred_at)
    ) ENGINE=InnoDB`);
  }

  async down(): Promise<void> {
    throw new Error('Rollback requires a reviewed plan');
  }
}
