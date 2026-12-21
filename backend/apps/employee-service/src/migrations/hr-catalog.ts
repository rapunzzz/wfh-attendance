import type { MigrationInterface, QueryRunner } from 'typeorm';

export class HrCatalog1760000000002 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`CREATE TABLE IF NOT EXISTS departments (id CHAR(36) PRIMARY KEY, name VARCHAR(100) NOT NULL UNIQUE, active BOOLEAN NOT NULL DEFAULT TRUE) ENGINE=InnoDB`);
    await db.query(`CREATE TABLE IF NOT EXISTS positions (id CHAR(36) PRIMARY KEY, department_id CHAR(36) NOT NULL, name VARCHAR(100) NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE, UNIQUE(department_id,name), UNIQUE(department_id,id), FOREIGN KEY(department_id) REFERENCES departments(id)) ENGINE=InnoDB`);
    await db.query(`INSERT INTO departments (id,name) SELECT UUID(), names.name FROM (SELECT DISTINCT department AS name FROM employees) names LEFT JOIN departments d ON d.name=names.name WHERE d.id IS NULL`);
    await db.query(`INSERT INTO positions (id,department_id,name) SELECT UUID(),d.id,n.position FROM (SELECT DISTINCT department,position FROM employees) n JOIN departments d ON d.name=n.department LEFT JOIN positions p ON p.department_id=d.id AND p.name=n.position WHERE p.id IS NULL`);
    if (!(await db.hasColumn('employees','department_id'))) await db.query(`ALTER TABLE employees ADD department_id CHAR(36), ADD position_id CHAR(36)`);
    await db.query(`UPDATE employees e JOIN departments d ON d.name=e.department JOIN positions p ON p.department_id=d.id AND p.name=e.position SET e.department_id=d.id,e.position_id=p.id WHERE e.department_id IS NULL`);
    if (!(await db.getTable('employees'))?.foreignKeys.some(k => k.name === 'fk_employee_assignment')) await db.query(`ALTER TABLE employees MODIFY department_id CHAR(36) NOT NULL, MODIFY position_id CHAR(36) NOT NULL, ADD CONSTRAINT fk_employee_assignment FOREIGN KEY(department_id,position_id) REFERENCES positions(department_id,id)`);
    await db.query(`CREATE TABLE IF NOT EXISTS employee_sequence (id TINYINT PRIMARY KEY, last_number BIGINT UNSIGNED NOT NULL) ENGINE=InnoDB`);
    await db.query(`INSERT INTO employee_sequence SELECT 1, COALESCE(MAX(CAST(SUBSTRING(employee_number,5) AS UNSIGNED)),0) FROM employees WHERE employee_number REGEXP '^EMP-[0-9]{1,15}$' ON DUPLICATE KEY UPDATE last_number=GREATEST(last_number,VALUES(last_number))`);
  }
  async down(): Promise<void> { throw new Error('Rollback requires a reviewed plan to preserve employee assignments'); }
}
