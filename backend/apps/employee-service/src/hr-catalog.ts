import { randomUUID } from 'node:crypto';
import type { DataSource, EntityManager } from 'typeorm';
import type { z } from 'zod';
import type { masterPage, masterSave, overviewQuery } from '../../../libs/contracts/src/employee.js';
import { rpcFailure } from '../../../libs/common/src/rpc.js';

type CatalogRow = {id:string;name:string;active:number;departmentId:string|null;department:string|null};
export class HrCatalog {
  constructor(private readonly db:DataSource) {}

  async list(q:z.output<typeof masterPage>) {
    const positions = q.kind === 'positions';
    const source = positions ? 'positions m JOIN departments d ON d.id=m.department_id' : 'departments m';
    const filters:string[] = [], args:unknown[] = [];
    if (q.search) { filters.push('LOCATE(?,m.name)>0'); args.push(q.search); }
    if (q.active) { filters.push('m.active=?'); args.push(q.active==='true'); if (positions && q.active==='true') filters.push('d.active=TRUE'); }
    if (positions && q.departmentId) { filters.push('m.department_id=?'); args.push(q.departmentId); }
    const where = filters.length ? ` WHERE ${filters.join(' AND ')}` : '';
    const [items,[count]] = await Promise.all([this.db.query<CatalogRow[]>(`SELECT m.id,m.name,m.active,${positions?'d.id AS departmentId,d.name AS department':'NULL AS departmentId,NULL AS department'} FROM ${source}${where} ORDER BY m.name,m.id LIMIT ? OFFSET ?`,[...args,q.limit,(q.page-1)*q.limit]), this.db.query<{total:number}[]>(`SELECT COUNT(*) total FROM ${source}${where}`,args)]);
    return {items:items.map(r=>({...r,active:!!r.active})),total:Number(count.total),page:q.page,limit:q.limit};
  }

  async save(q:z.output<typeof masterSave>) {
    const {kind,values:v}=q;
    if ((kind==='positions') !== !!v.departmentId) throw rpcFailure('INVALID_ASSIGNMENT');
    const id=q.id??randomUUID();
    try { await this.db.transaction(async tx=>{
      if (kind==='positions') {
        const [d]=await tx.query<{active:number}[]>('SELECT active FROM departments WHERE id=? FOR UPDATE',[v.departmentId]);
        if (!d || (!d.active && v.active)) throw rpcFailure('INVALID_ASSIGNMENT');
      }
      if(q.id) {
        const [old]=await tx.query<{id:string;department_id?:string}[]>(`SELECT * FROM ${kind} WHERE id=? FOR UPDATE`,[id]);
        if (!old) throw rpcFailure('EMPLOYEE_NOT_FOUND');
        // A position's parent is immutable: existing assignments must remain valid.
        if (kind==='positions' && old.department_id!==v.departmentId) throw rpcFailure('INVALID_ASSIGNMENT');
        await tx.query(`UPDATE ${kind} SET name=?,active=? WHERE id=?`,[v.name,v.active,id]);
      } else if(kind==='positions') await tx.query('INSERT INTO positions(id,name,active,department_id) VALUES(?,?,?,?)',[id,v.name,v.active,v.departmentId]);
      else await tx.query('INSERT INTO departments(id,name,active) VALUES(?,?,?)',[id,v.name,v.active]);
    }); } catch(error) { if ((error as {driverError?:{code?:string}}).driverError?.code==='ER_DUP_ENTRY') throw rpcFailure('MASTER_CONFLICT'); throw error; }
    return {id};
  }

  async overview(q:z.output<typeof overviewQuery>) {
    const where=q.departmentId?' WHERE e.department_id=?':''; const args=q.departmentId?[q.departmentId]:[];
    const [counts,departments]=await Promise.all([this.db.query<{status:string;total:number}[]>(`SELECT employment_status status,COUNT(*) total FROM employees e${where} GROUP BY employment_status`,args),this.db.query<{name:string;total:number}[]>(`SELECT d.name,COUNT(*) total FROM employees e JOIN departments d ON d.id=e.department_id${where} GROUP BY d.id,d.name ORDER BY total DESC,d.name LIMIT 6`,args)]);
    return {counts:counts.map(r=>({...r,total:Number(r.total)})),departments:departments.map(r=>({...r,total:Number(r.total)}))};
  }
}

export async function assignment(tx:EntityManager,departmentId:string,positionId:string) {
  const [row]=await tx.query<{department:string;position:string}[]>(`SELECT d.name department,p.name position FROM departments d JOIN positions p ON p.department_id=d.id WHERE d.id=? AND p.id=? AND d.active AND p.active FOR SHARE`,[departmentId,positionId]);
  if(!row) throw rpcFailure('INVALID_ASSIGNMENT');
  return row;
}
