import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ATTENDANCE, ATTENDANCE_TIMEZONE, employeeSnapshot } from '../../../libs/contracts/src/attendance.js';
import type { AttendanceAction, AttendanceFailure } from '../../../libs/contracts/src/attendance.js';
import { InternalClient, rpcFailure } from '../../../libs/common/src/rpc.js';
import { normalizePhoto, PhotoStorage } from './photo-storage.js';
import { lateSeconds, nextBusinessDate, ruleFor, scheduleView } from './attendance-rules.js';
import type { Schedule, ScheduleSnapshot } from './attendance-rules.js';

export const ATTENDANCE_EMPLOYEE_CLIENT = Symbol('ATTENDANCE_EMPLOYEE_CLIENT');
const formatter = new Intl.DateTimeFormat('en', {
  timeZone: ATTENDANCE_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit',
});

export function attendanceDate(time: Date) {
  const parts = Object.fromEntries(formatter.formatToParts(time).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

type Row = ScheduleSnapshot & {
  id: string; employee_id: string; employee_number_snapshot: string; employee_name_snapshot: string;
  department_snapshot: string; check_in_at: Date; check_out_at: Date | null; check_in_photo_hash: string;
};

@Injectable()
export class AttendanceServiceService {
  private readonly logger = new Logger(AttendanceServiceService.name);

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @Inject(ATTENDANCE_EMPLOYEE_CLIENT) private readonly employees: InternalClient,
    @Inject(PhotoStorage) private readonly photos: PhotoStorage,
  ) {}

  async today(employeeId: string, correlationId: string) {
    const date = attendanceDate(new Date());
    await this.eligible(employeeId, correlationId);
    const row=await this.find(employeeId,date);
    const snapshot=row?scheduleView(row):null;
    const schedule=snapshot??(row?.check_out_at?null:await ruleFor(this.db,date));
    // A pending rule can guide today's open checkout without changing the check-in snapshot.
    const tomorrow = nextBusinessDate(date);
    const pending = row && !row.check_out_at ? await ruleFor(this.db, tomorrow) : null;
    const countdownCheckOut = pending?.effectiveDate === tomorrow ? pending.checkOut : schedule?.checkOut ?? null;
    return { ...this.view(date,row,schedule), countdownCheckOut: row && !row.check_out_at ? countdownCheckOut : null };
  }

  async submit(action: AttendanceAction, employeeId: string, buffer: Buffer | undefined, correlationId: string) {
    const now = new Date();
    const date = attendanceDate(now);
    const employee = await this.eligible(employeeId, correlationId);
    const prior = await this.find(employeeId, date);
    if (action === 'check-in' && prior) throw rpcFailure('ALREADY_CHECKED_IN');
    if (action === 'check-out' && !prior) throw rpcFailure('CHECK_IN_REQUIRED');
    if (action === 'check-out' && prior?.check_out_at) throw rpcFailure('ALREADY_CHECKED_OUT');
    const { data, hash } = await normalizePhoto(buffer);
    if (prior?.check_in_photo_hash === hash) throw rpcFailure('PHOTO_MUST_BE_DISTINCT');
    const schedule=prior?scheduleView(prior):await ruleFor(this.db,date);
    const late=prior?prior.late_seconds:schedule?lateSeconds(date,schedule.checkIn,now):null;

    const key = await this.photos.save(data);
    const recordId = prior?.id ?? randomUUID();
    let checkoutWon = true;
    try {
      if (prior) {
        const result = await this.db.query<{ affectedRows: number }>(`UPDATE attendances SET
          check_out_at = ?, check_out_photo_key = ?, check_out_photo_hash = ?, updated_at = ?
          WHERE id = ? AND check_out_at IS NULL AND check_in_at <= ? AND check_in_photo_hash <> ?`,
        [now, key, hash, now, prior.id, now, hash]);
        checkoutWon = result.affectedRows === 1;
      } else {
        await this.db.query(`INSERT INTO attendances (id, employee_id, employee_number_snapshot,
          employee_name_snapshot, department_snapshot, attendance_date, check_in_at, check_in_photo_key,
          check_in_photo_hash, created_at, updated_at, scheduled_check_in, scheduled_check_out, late_seconds)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [recordId, employeeId, employee.employeeNumber, employee.fullName, employee.department, date, now, key, hash, now, now,schedule?.checkIn??null,schedule?.checkOut??null,late]);
      }
    } catch (error) {
      const driverError = (error as { driverError?: { errno?: number; code?: string } }).driverError;
      // A MySQL rejection has a numeric server error. A broken connection can leave a committed write.
      if (driverError?.errno && driverError.errno > 0) await this.discard(key, correlationId);
      else this.logger.warn({ event: 'ATTENDANCE_WRITE_OUTCOME_UNKNOWN', correlationId, recordId });
      if (!prior && driverError?.code === 'ER_DUP_ENTRY') throw rpcFailure('ALREADY_CHECKED_IN');
      throw error;
    }
    if (!checkoutWon) {
      await this.discard(key, correlationId);
      const current = await this.find(employeeId, date);
      const code: AttendanceFailure = current?.check_out_at ? 'ALREADY_CHECKED_OUT' : 'CHECK_IN_REQUIRED';
      throw rpcFailure(code);
    }

    return this.view(date, prior ? { ...prior, check_out_at: now } : {
      id: recordId, employee_id: employeeId, employee_number_snapshot: employee.employeeNumber,
      employee_name_snapshot: employee.fullName, department_snapshot: employee.department,
      check_in_at: now, check_out_at: null, check_in_photo_hash: hash,
      scheduled_check_in:schedule?.checkIn??null,scheduled_check_out:schedule?.checkOut??null,late_seconds:late,
    },schedule);
  }

  private async eligible(employeeId: string, correlationId: string) {
    const result = await this.employees.call(ATTENDANCE.employeeSnapshot, { employeeId }, correlationId)
      .then((value) => employeeSnapshot.parse(value)).catch(() => { throw rpcFailure('SERVICE_UNAVAILABLE'); });
    if (!result.active) throw rpcFailure('EMPLOYEE_NOT_ELIGIBLE');
    return result;
  }

  private async find(employeeId: string, date: string) {
    const [row] = await this.db.query<Row[]>(`SELECT id, employee_id, employee_number_snapshot,
      employee_name_snapshot, department_snapshot, check_in_at, check_out_at, check_in_photo_hash,
      scheduled_check_in,scheduled_check_out,late_seconds
      FROM attendances WHERE employee_id = ? AND attendance_date = ?`, [employeeId, date]);
    return row;
  }

  private view(businessDate: string, row:Row|undefined, schedule:Schedule|null) {
    return {
      businessDate, timezone: ATTENDANCE_TIMEZONE,
      schedule:schedule?{checkIn:schedule.checkIn,checkOut:schedule.checkOut}:null,
      status: row ? (row.check_out_at ? 'COMPLETED' : 'CHECKED_IN') : 'NOT_CHECKED_IN',
      attendance: row ? {
        id: row.id, employeeId: row.employee_id, employeeNumber: row.employee_number_snapshot,
        employeeName: row.employee_name_snapshot, department: row.department_snapshot,
        checkInAt: row.check_in_at.toISOString(), checkOutAt: row.check_out_at?.toISOString() ?? null,
        hasCheckInEvidence: true, hasCheckOutEvidence: Boolean(row.check_out_at),
        lateSeconds:row.late_seconds,
      } : null,
    };
  }

  private async discard(key: string, correlationId: string) {
    try {
      await this.photos.remove(key);
    } catch {
      this.logger.warn({ event: 'ATTENDANCE_PHOTO_CLEANUP_FAILED', correlationId });
    }
  }
}
