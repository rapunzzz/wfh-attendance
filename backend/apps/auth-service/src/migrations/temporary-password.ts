import type { MigrationInterface, QueryRunner } from 'typeorm';
export class TemporaryPassword1760000000002 implements MigrationInterface {
  async up(db: QueryRunner) {
    if (!(await db.hasColumn('users','must_change_password'))) await db.query('ALTER TABLE users ADD must_change_password BOOLEAN NOT NULL DEFAULT FALSE');
  }
  async down(): Promise<void> { throw new Error('Rollback requires a reviewed account migration'); }
}
