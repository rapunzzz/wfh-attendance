import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { EntityManager } from 'typeorm';
import type { z } from 'zod';
import { AUTH } from '../../../libs/contracts/src/auth.js';
import type { createEmployee, updateEmployee } from '../../../libs/contracts/src/employee.js';
import { InternalClient, rpcFailure } from '../../../libs/common/src/rpc.js';

export const ACCOUNT_CLIENT = Symbol('ACCOUNT_CLIENT');
type Employee = {
  id: string; employeeNumber: string; fullName: string; email: string; department: string;
  position: string; joinedAt: string; employmentStatus: 'PENDING' | 'ACTIVE' | 'INACTIVE';
};
type Actor = { id: string; correlationId: string };
type Action = 'CREATE' | 'ACTIVATE' | 'UPDATE' | 'DEACTIVATE';
const columns = `id, employee_number AS employeeNumber, full_name AS fullName, email, department, position,
  DATE_FORMAT(joined_at, '%Y-%m-%d') AS joinedAt, employment_status AS employmentStatus`;
const editable = { fullName: 'full_name', department: 'department', position: 'position', joinedAt: 'joined_at' } as const;

@Injectable()
export class EmployeeServiceService {
  constructor(@InjectDataSource() private readonly db: DataSource, @Inject(ACCOUNT_CLIENT) private readonly auth: InternalClient) {}

  async eligibility(employeeId: string) {
    const [employee] = await this.db.query<{ employment_status: string }[]>(
      'SELECT employment_status FROM employees WHERE id = ?', [employeeId],
    );
    return { active: employee?.employment_status === 'ACTIVE' };
  }

  async attendanceSnapshot(employeeId: string) {
    const [employee] = await this.db.query<Pick<Employee, 'employeeNumber' | 'fullName' | 'department'>[]>(`
      SELECT employee_number AS employeeNumber, full_name AS fullName, department
      FROM employees WHERE id = ? AND employment_status = 'ACTIVE'`, [employeeId]);
    return employee ? { active: true, ...employee } : { active: false };
  }

  async list(page: number, limit: number) {
    const [items, [count]] = await Promise.all([
      this.db.query<Employee[]>(`SELECT ${columns} FROM employees ORDER BY employee_number LIMIT ? OFFSET ?`, [limit, (page - 1) * limit]),
      this.db.query<{ total: string | number }[]>('SELECT COUNT(*) AS total FROM employees'),
    ]);
    return { items, page, limit, total: Number(count.total) };
  }

  get(employeeId: string) {
    return this.find(this.db.manager, employeeId);
  }

  async create(input: z.output<typeof createEmployee>, actor: Actor) {
    const { employeeNumber, email, initialPassword, fullName, department, position, joinedAt } = input;
    const proposedId = randomUUID();
    let employee: Employee;
    try {
      employee = await this.db.transaction(async (tx) => {
        await tx.query(`INSERT INTO employees (id, employee_number, email, full_name, department, position, joined_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`, [proposedId, employeeNumber, email, fullName, department, position, joinedAt]);
        await this.audit(tx, proposedId, actor, 'CREATE');
        return this.find(tx, proposedId);
      });
    } catch (error) {
      if ((error as { driverError?: { code?: string } }).driverError?.code !== 'ER_DUP_ENTRY') throw error;
      const matches = await this.db.query<Employee[]>(`SELECT ${columns} FROM employees WHERE employee_number = ? OR email = ?`,
        [employeeNumber, email]);
      const same = matches.find((row) => row.employeeNumber === employeeNumber && row.email === email);
      if (!same || same.employmentStatus !== 'PENDING') {
        throw rpcFailure(matches.some((row) => row.employeeNumber === employeeNumber) ? 'EMPLOYEE_NUMBER_EXISTS' : 'EMAIL_EXISTS');
      }
      employee = same;
    }

    const employeeId = employee.id;
    await this.accountCommand(AUTH.provision, { employeeId, email, initialPassword }, actor, 'PROVISIONING_INCOMPLETE');
    await this.accountCommand(AUTH.enable, { employeeId }, actor, 'PROVISIONING_INCOMPLETE');
    return this.db.transaction(async (tx) => {
      const current = await this.find(tx, employeeId, true);
      if (current.employmentStatus === 'INACTIVE') throw rpcFailure('EMPLOYEE_INACTIVE');
      if (current.employmentStatus === 'ACTIVE') return current;
      await tx.query("UPDATE employees SET employment_status = 'ACTIVE' WHERE id = ?", [employeeId]);
      await this.audit(tx, employeeId, actor, 'ACTIVATE');
      return this.find(tx, employeeId);
    });
  }

  async update(employeeId: string, changes: z.output<typeof updateEmployee>, actor: Actor) {
    return this.db.transaction(async (tx) => {
      const existing = await this.find(tx, employeeId, true);
      if (existing.employmentStatus === 'INACTIVE') throw rpcFailure('EMPLOYEE_INACTIVE');
      const entries = Object.entries(changes) as [keyof typeof editable, string][];
      await tx.query(`UPDATE employees SET ${entries.map(([key]) => `${editable[key]} = ?`).join(', ')} WHERE id = ?`,
        [...entries.map(([, value]) => value), employeeId]);
      await this.audit(tx, employeeId, actor, 'UPDATE');
      return this.find(tx, employeeId);
    });
  }

  async deactivate(employeeId: string, actor: Actor) {
    await this.db.transaction(async (tx) => {
      const employee = await this.find(tx, employeeId, true);
      if (employee.employmentStatus === 'INACTIVE') return;
      await tx.query("UPDATE employees SET employment_status = 'INACTIVE', deactivated_at = UTC_TIMESTAMP(3) WHERE id = ?", [employeeId]);
      await this.audit(tx, employeeId, actor, 'DEACTIVATE');
    });
    // Repeat the Auth command even if already inactive, to recover a partial deactivation.
    await this.accountCommand(AUTH.disable, { employeeId }, actor, 'DEACTIVATION_INCOMPLETE');
  }

  private async find(tx: EntityManager, employeeId: string, lock = false) {
    const [employee] = await tx.query<Employee[]>(`SELECT ${columns} FROM employees WHERE id = ?${lock ? ' FOR UPDATE' : ''}`, [employeeId]);
    if (!employee) throw rpcFailure('EMPLOYEE_NOT_FOUND');
    return employee;
  }

  private async accountCommand(pattern: string, input: unknown, actor: Actor, fallback: 'PROVISIONING_INCOMPLETE' | 'DEACTIVATION_INCOMPLETE') {
    let result: { ok: boolean };
    try {
      result = await this.auth.call<{ ok: boolean }>(pattern, input, actor.correlationId);
    } catch (error) {
      const code = (error as { code?: unknown } | undefined)?.code;
      if (code === 'EMAIL_EXISTS' || code === 'EMPLOYEE_INACTIVE') throw rpcFailure(code);
      throw rpcFailure(fallback);
    }
    if (result?.ok !== true) throw rpcFailure(fallback);
  }

  private audit(tx: EntityManager, employeeId: string, actor: Actor, action: Action) {
    return tx.query('INSERT INTO employee_audit (id, employee_id, actor_id, correlation_id, action) VALUES (?, ?, ?, ?, ?)',
      [randomUUID(), employeeId, actor.id, actor.correlationId, action]);
  }
}
