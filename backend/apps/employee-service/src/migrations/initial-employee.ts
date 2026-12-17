import type { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialEmployee1760000000000 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`CREATE TABLE IF NOT EXISTS employees (
      id CHAR(36) PRIMARY KEY,
      employee_number VARCHAR(30) NOT NULL UNIQUE,
      full_name VARCHAR(120) NOT NULL,
      email VARCHAR(254) NOT NULL UNIQUE,
      department VARCHAR(100) NOT NULL,
      position VARCHAR(100) NOT NULL,
      joined_at DATE NOT NULL,
      employment_status ENUM('PENDING', 'ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'PENDING',
      deactivated_at DATETIME(3) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
    ) ENGINE=InnoDB`);
  }

  async down(): Promise<void> {
    throw new Error('This migration contains employee data; rollback requires a reviewed plan');
  }
}
