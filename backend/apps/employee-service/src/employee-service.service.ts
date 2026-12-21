import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { EntityManager } from 'typeorm';
import type { z } from 'zod';
import { AUTH } from '../../../libs/contracts/src/auth.js';
import type { createEmployee, updateEmployee, employeePage } from '../../../libs/contracts/src/employee.js';
import { assignment, HrCatalog } from './hr-catalog.js';
import { InternalClient, rpcFailure } from '../../../libs/common/src/rpc.js';

export const ACCOUNT_CLIENT = Symbol('ACCOUNT_CLIENT');
type Employee = {
  id: string; employeeNumber: string; fullName: string; email: string; department: string;
  position: string; departmentId:string; positionId:string; joinedAt: string; employmentStatus: 'PENDING' | 'ACTIVE' | 'INACTIVE';
};
type Actor = { id: string; correlationId: string };
type Action = 'CREATE' | 'ACTIVATE' | 'UPDATE' | 'DEACTIVATE';
const columns = `e.id, e.employee_number AS employeeNumber, e.full_name AS fullName, e.email, d.name AS department, p.name AS position,e.department_id AS departmentId,e.position_id AS positionId,
  DATE_FORMAT(e.joined_at, '%Y-%m-%d') AS joinedAt, e.employment_status AS employmentStatus`;
const source = 'employees e JOIN departments d ON d.id=e.department_id JOIN positions p ON p.id=e.position_id';

@Injectable()
export class EmployeeServiceService {
  readonly catalog:HrCatalog;
  constructor(@InjectDataSource() private readonly db: DataSource, @Inject(ACCOUNT_CLIENT) private readonly auth: InternalClient) { this.catalog=new HrCatalog(db); }

  async eligibility(employeeId: string) {
    const [employee] = await this.db.query<{ employment_status: string }[]>(
      'SELECT employment_status FROM employees WHERE id = ?', [employeeId],
    );
    return { active: employee?.employment_status === 'ACTIVE' };
  }

  async attendanceSnapshot(employeeId: string) {
    const [employee] = await this.db.query<Pick<Employee, 'employeeNumber' | 'fullName' | 'department'>[]>(`
      SELECT e.employee_number AS employeeNumber, e.full_name AS fullName, d.name AS department
      FROM ${source} WHERE e.id = ? AND e.employment_status = 'ACTIVE'`, [employeeId]);
    return employee ? { active: true, ...employee } : { active: false };
  }

  async list(q:z.output<typeof employeePage>) {
    const {page,limit}=q;
    const filters:string[]=[],args:string[]=[];
    if(q.search){filters.push('(LOCATE(?,e.full_name)>0 OR LOCATE(?,e.email)>0 OR LOCATE(?,e.employee_number)>0)');args.push(q.search,q.search,q.search);}
    for(const [field,value] of [['e.department_id',q.departmentId],['e.position_id',q.positionId],['e.employment_status',q.status]]) if(value){filters.push(`${field}=?`);args.push(value);}
    const where=filters.length?` WHERE ${filters.join(' AND ')}`:'';
    const sort={employeeNumber:'e.employee_number',fullName:'e.full_name',department:'d.name',position:'p.name',employmentStatus:'e.employment_status',joinedAt:'e.joined_at'}[q.sort];
    const [items, [count]] = await Promise.all([
      this.db.query<Employee[]>(`SELECT ${columns} FROM ${source}${where} ORDER BY ${sort} ${q.direction==='desc'?'DESC':'ASC'},e.id LIMIT ? OFFSET ?`, [...args,limit, (page - 1) * limit]),
      this.db.query<{ total: string | number }[]>(`SELECT COUNT(*) AS total FROM ${source}${where}`,args),
    ]);
    return { items, page, limit, total: Number(count.total) };
  }

  get(employeeId: string) {
    return this.find(this.db.manager, employeeId);
  }

  async create(input: z.output<typeof createEmployee>, actor: Actor) {
    const { email, fullName, departmentId, positionId, joinedAt } = input;
    const proposedId = randomUUID();
    try {
      await this.db.transaction(async (tx) => {
        const {department,position}=await assignment(tx,departmentId,positionId);
        await tx.query('UPDATE employee_sequence SET last_number=last_number+1 WHERE id=1');
        const [seq]=await tx.query<{n:string}[]>('SELECT CAST(last_number AS CHAR) n FROM employee_sequence WHERE id=1');
        const employeeNumber=`EMP-${seq.n.padStart(5,'0')}`;
        await tx.query(`INSERT INTO employees (id, employee_number, email, full_name, department, position, joined_at,department_id,position_id)
          VALUES (?, ?, ?, ?, ?, ?, ?,?,?)`, [proposedId, employeeNumber, email, fullName, department, position, joinedAt,departmentId,positionId]);
        await this.audit(tx, proposedId, actor, 'CREATE');
      });
    } catch (error) {
      if ((error as { driverError?: { code?: string } }).driverError?.code !== 'ER_DUP_ENTRY') throw error;
      throw rpcFailure('EMAIL_EXISTS');
    }

    return this.credentials(proposedId,'activate',actor,'PENDING');
  }

  async credentials(employeeId:string, action:'activate'|'reset-password', actor:Actor, expected?:Employee['employmentStatus']) {
    return this.db.transaction(async (tx) => {
      const current = await this.find(tx, employeeId, true);
      if ((expected && current.employmentStatus!==expected) || (action==='reset-password') !== (current.employmentStatus==='ACTIVE')) throw rpcFailure('INVALID_TRANSITION');
      let issued:{temporaryPassword:string};
      try { issued=await this.auth.call(AUTH.issue,{employeeId,email:current.email},actor.correlationId); }
      catch(err){throw rpcFailure((err as {code?:string})?.code==='EMAIL_EXISTS'?'EMAIL_EXISTS':'PROVISIONING_INCOMPLETE');}
      await tx.query("UPDATE employees SET employment_status='ACTIVE',deactivated_at=NULL WHERE id=?",[employeeId]);
      await this.audit(tx, employeeId, actor, action==='activate'?'ACTIVATE':'UPDATE');
      return {employee:{...current,employmentStatus:'ACTIVE'},temporaryPassword:issued.temporaryPassword};
    });
  }

  async update(employeeId: string, changes: z.output<typeof updateEmployee>, actor: Actor) {
    return this.db.transaction(async (tx) => {
      const existing = await this.find(tx, employeeId, true);
      if (existing.employmentStatus === 'INACTIVE') throw rpcFailure('EMPLOYEE_INACTIVE');
      const next={...existing,...changes};
      const labels=(next.departmentId!==existing.departmentId || next.positionId!==existing.positionId) ? await assignment(tx,next.departmentId,next.positionId) : existing;
      await tx.query('UPDATE employees SET full_name=?,joined_at=?,department_id=?,position_id=?,department=?,position=? WHERE id=?',[next.fullName,next.joinedAt,next.departmentId,next.positionId,labels.department,labels.position,employeeId]);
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
    await this.db.transaction(async tx=>{
      const current=await this.find(tx,employeeId,true);
      if(current.employmentStatus!=='INACTIVE') throw rpcFailure('INVALID_TRANSITION');
      await this.accountCommand(AUTH.disable, { employeeId }, actor, 'DEACTIVATION_INCOMPLETE');
    });
  }

  private async find(tx: EntityManager, employeeId: string, lock = false) {
    const [employee] = await tx.query<Employee[]>(`SELECT ${columns} FROM ${source} WHERE e.id = ?${lock ? ' FOR UPDATE OF e' : ''}`, [employeeId]);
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
