import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DataSource } from 'typeorm';
import type { InternalClient } from '../../../libs/common/src/rpc.js';
import { AttendanceServiceService } from './attendance-service.service.js';
import type { PhotoStorage } from './photo-storage.js';

describe('today checkout countdown', () => {
  afterEach(() => vi.useRealTimers());

  function service({ completed = false, withSnapshot = false } = {}) {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-21T04:27:00Z'));
    const query = vi.fn(async (sql: string, args: string[]) => {
      if (sql.includes('FROM attendances')) return [{
        id: 'record', check_in_at: new Date('2026-12-21T04:00:00Z'),
        check_out_at: completed ? new Date('2026-12-21T04:10:00Z') : null,
        scheduled_check_in: withSnapshot ? '08:00' : null,
        scheduled_check_out: withSnapshot ? '16:00' : null,
        late_seconds: withSnapshot ? 10_500 : null,
      }];
      return args[0] === '2026-12-22' ? [{ checkIn: '09:00', checkOut: '17:00', effectiveDate: '2026-12-22' }] : [];
    });
    const employees = { call: async () => ({ active: true, employeeNumber: 'EMP-001', fullName: 'Demo', department: 'Demo' }) };
    return new AttendanceServiceService({ query } as unknown as DataSource, employees as unknown as InternalClient, {} as PhotoStorage);
  }

  it('supplies the new countdown for an open record with no schedule snapshot', async () => {
    expect(await service().today('employee', 'request')).toMatchObject({
      schedule: null, countdownCheckOut: '17:00', attendance: { lateSeconds: null },
    });
  });

  it('preserves the original snapshot and lateness when the countdown target changes', async () => {
    expect(await service({ withSnapshot: true }).today('employee', 'request')).toMatchObject({
      schedule: { checkIn: '08:00', checkOut: '16:00' }, countdownCheckOut: '17:00', attendance: { lateSeconds: 10_500 },
    });
  });

  it('does not apply the new countdown to a completed record', async () => {
    expect(await service({ completed: true }).today('employee', 'request')).toMatchObject({
      status: 'COMPLETED', schedule: null, countdownCheckOut: null,
    });
  });
});
