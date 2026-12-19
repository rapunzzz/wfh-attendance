import type { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialAttendance1760000000000 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`CREATE TABLE IF NOT EXISTS attendances (
      id CHAR(36) PRIMARY KEY,
      employee_id CHAR(36) NOT NULL,
      employee_number_snapshot VARCHAR(30) NOT NULL,
      employee_name_snapshot VARCHAR(120) NOT NULL,
      department_snapshot VARCHAR(100) NOT NULL,
      attendance_date DATE NOT NULL,
      check_in_at DATETIME(3) NOT NULL,
      check_in_photo_key VARCHAR(255) NOT NULL,
      check_in_photo_hash CHAR(64) NOT NULL,
      check_out_at DATETIME(3) NULL,
      check_out_photo_key VARCHAR(255) NULL,
      check_out_photo_hash CHAR(64) NULL,
      created_at DATETIME(3) NOT NULL,
      updated_at DATETIME(3) NOT NULL,
      UNIQUE KEY uq_attendance_employee_date (employee_id, attendance_date),
      INDEX ix_attendance_date (attendance_date),
      CONSTRAINT ck_checkout_photo CHECK ((check_out_at IS NULL) = (check_out_photo_key IS NULL)
        AND (check_out_at IS NULL) = (check_out_photo_hash IS NULL)),
      CONSTRAINT ck_checkout_time CHECK (check_out_at >= check_in_at),
      CONSTRAINT ck_photo_distinct CHECK (check_out_photo_hash <> check_in_photo_hash)
    ) ENGINE=InnoDB`);
  }

  async down(): Promise<void> {
    throw new Error('Rollback requires a reviewed plan for attendance and photo evidence');
  }
}
