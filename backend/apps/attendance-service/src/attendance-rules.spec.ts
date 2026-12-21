import { describe,expect,it } from 'vitest';
import { attendanceRuleInput } from '../../../libs/contracts/src/attendance.js';
import { lateSeconds,nextBusinessDate } from './attendance-rules.js';

describe('WIB check-in rules',()=>{
  it.each([['01:04:59.000',0],['01:05:00.999',0],['01:05:01.000',1],['01:08:30.000',210]])('at %s UTC counts %s seconds after tolerance',(time,expected)=>{
    expect(lateSeconds('2026-12-21','08:00',new Date(`2026-12-21T${time}Z`))).toBe(expected);
  });
  it('rolls over the year and validates same-day schedules',()=>{
    expect(nextBusinessDate('2026-12-31')).toBe('2027-01-01');
    expect(attendanceRuleInput.safeParse({checkIn:'08:00',checkOut:'17:00'}).success).toBe(true);
    expect(attendanceRuleInput.safeParse({checkIn:'17:00',checkOut:'08:00'}).success).toBe(false);
    expect(attendanceRuleInput.safeParse({checkIn:'08:80',checkOut:'17:00'}).success).toBe(false);
  });
});
