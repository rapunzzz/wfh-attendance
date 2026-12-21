import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AttendanceRules1760000000001 implements MigrationInterface {
  async up(db:QueryRunner) {
    await db.query(`CREATE TABLE IF NOT EXISTS attendance_rules (
      effective_date DATE PRIMARY KEY, check_in CHAR(5) NOT NULL, check_out CHAR(5) NOT NULL
    ) ENGINE=InnoDB`);
    if (!(await db.hasColumn('attendances','scheduled_check_in'))) {
      await db.query(`ALTER TABLE attendances ADD scheduled_check_in CHAR(5) NULL,
        ADD scheduled_check_out CHAR(5) NULL, ADD late_seconds INT UNSIGNED NULL`);
    }
  }
  async down():Promise<void> { throw new Error('Rollback requires a reviewed plan to retain attendance rules and snapshots'); }
}
