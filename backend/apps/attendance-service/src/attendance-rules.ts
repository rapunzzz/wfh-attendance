import type { DataSource } from 'typeorm';
import { CHECK_IN_GRACE_SECONDS } from '../../../libs/contracts/src/attendance.js';

export type Schedule = {checkIn:string;checkOut:string};
type Rule = Schedule & { effectiveDate:string };
export type ScheduleSnapshot = {scheduled_check_in:string|null;scheduled_check_out:string|null;late_seconds:number|null};

export function nextBusinessDate(date:string) {
  const time=new Date(`${date}T00:00:00Z`);
  time.setUTCDate(time.getUTCDate()+1);
  return time.toISOString().slice(0,10);
}

export function lateSeconds(date:string, checkIn:string, actual:Date) {
  const scheduled=Date.parse(`${date}T${checkIn}:00+07:00`);
  return Math.max(0,Math.floor((actual.getTime()-scheduled)/1000)-CHECK_IN_GRACE_SECONDS);
}

export async function ruleFor(db:DataSource,date:string) {
  const [rule]=await db.query<Rule[]>(`SELECT DATE_FORMAT(effective_date,'%Y-%m-%d') effectiveDate, check_in checkIn, check_out checkOut
    FROM attendance_rules WHERE effective_date<=? ORDER BY effective_date DESC LIMIT 1`,[date]);
  return rule??null;
}

export function scheduleView(row:ScheduleSnapshot) {
  return row.scheduled_check_in && row.scheduled_check_out ? {checkIn:row.scheduled_check_in,checkOut:row.scheduled_check_out} : null;
}
