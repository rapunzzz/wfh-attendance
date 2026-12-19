import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ATTENDANCE_TIMEZONE } from '../../../libs/contracts/src/attendance.js';
import type { AttendanceAction, AttendanceListQuery, MonitoringActor } from '../../../libs/contracts/src/attendance.js';
import { rpcFailure } from '../../../libs/common/src/rpc.js';
import { attendanceDate } from './attendance-service.service.js';
import { PhotoStorage } from './photo-storage.js';

const columns = `id, employee_id, employee_number_snapshot, employee_name_snapshot, department_snapshot,
  DATE_FORMAT(attendance_date, '%Y-%m-%d') AS business_date, check_in_at, check_out_at`;

type RecordRow = {
  id: string; employee_id: string; employee_number_snapshot: string; employee_name_snapshot: string;
  department_snapshot: string; business_date: string; check_in_at: Date; check_out_at: Date | null;
};

@Injectable()
export class MonitoringService {
  private readonly logger = new Logger(MonitoringService.name);

  constructor(@InjectDataSource() private readonly db: DataSource, @Inject(PhotoStorage) private readonly photos: PhotoStorage) {}

  async list(actor: MonitoringActor, query: AttendanceListQuery, scope: 'all' | 'self') {
    if ((scope === 'all' && actor.role !== 'HR_ADMIN') || (scope === 'self' && actor.role !== 'EMPLOYEE')) {
      throw rpcFailure('FORBIDDEN');
    }
    const today = attendanceDate(new Date());
    const where: string[] = [];
    const values: (string | number)[] = [];
    if (actor.role === 'EMPLOYEE') { where.push('employee_id = ?'); values.push(actor.employeeId); }
    if (query.from) { where.push('attendance_date >= ?'); values.push(query.from); }
    if (query.to) { where.push('attendance_date <= ?'); values.push(query.to); }
    if (query.department) { where.push('department_snapshot = ?'); values.push(query.department); }
    if (query.search) {
      where.push('(LOCATE(?, employee_number_snapshot) > 0 OR LOCATE(?, employee_name_snapshot) > 0 OR LOCATE(?, department_snapshot) > 0)');
      values.push(query.search, query.search, query.search);
    }
    if (query.status === 'COMPLETED') where.push('check_out_at IS NOT NULL');
    if (query.status === 'CHECKED_IN' || query.status === 'INCOMPLETE') {
      where.push(`check_out_at IS NULL AND attendance_date ${query.status === 'INCOMPLETE' ? '<' : '='} ?`);
      values.push(today);
    }
    const condition = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const { page, limit } = query;
    const [rows, [count]] = await Promise.all([
      this.db.query<RecordRow[]>(`SELECT ${columns} FROM attendances ${condition}
        ORDER BY attendance_date DESC, check_in_at DESC, id DESC LIMIT ? OFFSET ?`, [...values, limit, (page - 1) * limit]),
      this.db.query<{ total: number | string }[]>(`SELECT COUNT(*) AS total FROM attendances ${condition}`, values),
    ]);
    return { items: rows.map((row) => this.view(row, today)), page, limit, total: Number(count.total) };
  }

  async detail(actor: MonitoringActor, attendanceId: string) {
    const [row] = await this.db.query<RecordRow[]>(`SELECT ${columns} FROM attendances WHERE id = ?${this.ownerClause(actor)}`,
      this.recordParams(actor, attendanceId));
    if (!row) throw rpcFailure('ATTENDANCE_NOT_FOUND');
    return this.view(row, attendanceDate(new Date()));
  }

  async evidence(actor: MonitoringActor, attendanceId: string, event: AttendanceAction, correlationId: string) {
    const column = event === 'check-in' ? 'check_in_photo_key' : 'check_out_photo_key';
    const [row] = await this.db.query<{ photo_key: string | null }[]>(`SELECT ${column} AS photo_key
      FROM attendances WHERE id = ?${this.ownerClause(actor)}`, this.recordParams(actor, attendanceId));
    if (!row?.photo_key) throw rpcFailure('EVIDENCE_NOT_FOUND');
    try {
      return await this.photos.read(row.photo_key);
    } catch (error) {
      this.logger.warn({ event: 'ATTENDANCE_EVIDENCE_READ_FAILED', correlationId });
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw rpcFailure('EVIDENCE_NOT_FOUND');
      throw error;
    }
  }

  private ownerClause(actor: MonitoringActor) {
    return actor.role === 'EMPLOYEE' ? ' AND employee_id = ?' : '';
  }

  private recordParams(actor: MonitoringActor, attendanceId: string) {
    return actor.role === 'EMPLOYEE' ? [attendanceId, actor.employeeId] : [attendanceId];
  }

  private view(row: RecordRow, today: string) {
    return {
      id: row.id, employeeId: row.employee_id, employeeNumber: row.employee_number_snapshot,
      employeeName: row.employee_name_snapshot, department: row.department_snapshot,
      businessDate: row.business_date, timezone: ATTENDANCE_TIMEZONE,
      status: row.check_out_at ? 'COMPLETED' : row.business_date < today ? 'INCOMPLETE' : 'CHECKED_IN',
      checkInAt: row.check_in_at.toISOString(), checkOutAt: row.check_out_at?.toISOString() ?? null,
      hasCheckInEvidence: true, hasCheckOutEvidence: Boolean(row.check_out_at),
    };
  }
}
