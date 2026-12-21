import { z } from 'zod';
import { id } from './auth.js';

export const ATTENDANCE = {
  today: 'attendance.today', employeeSnapshot: 'employee.attendance.snapshot',
  list: 'attendance.list', history: 'attendance.history', detail: 'attendance.detail',
  rules: 'attendance.rules.get', saveRule: 'attendance.rules.save', lateness: 'attendance.lateness.list',
} as const;
export const ATTENDANCE_TIMEZONE = 'Asia/Jakarta';
export const CHECK_IN_GRACE_SECONDS = 300;
const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
export const attendanceRuleInput = z.object({checkIn:clock,checkOut:clock}).strict().refine(r=>r.checkIn<r.checkOut);
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const photoUploadOptions = { limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 0, parts: 2 } };
export const attendanceActor = z.object({ employeeId: id, role: z.literal('EMPLOYEE') }).strict();
export type AttendanceActor = z.infer<typeof attendanceActor>;
export type AttendanceAction = 'check-in' | 'check-out';
export const evidenceEvent = z.enum(['check-in', 'check-out']);
export const monitoringActor = z.discriminatedUnion('role', [
  z.object({ role: z.literal('HR_ADMIN'), employeeId: z.null() }).strict(), attendanceActor,
]);
export type MonitoringActor = z.infer<typeof monitoringActor>;
export const attendanceRecordId = z.object({ attendanceId: id }).strict();

const paging = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  from: z.iso.date().optional(), to: z.iso.date().optional(),
}).strict();
const validRange = ({ from, to }: { from?: string; to?: string }) => !from || !to || from <= to;
export const attendanceHistoryQuery = paging.refine(validRange);
export const attendanceListQuery = paging.extend({
  search: z.string().trim().min(1).max(120).optional(),
  department: z.string().trim().min(1).max(100).optional(),
  status: z.enum(['CHECKED_IN', 'COMPLETED', 'INCOMPLETE']).optional(),
}).refine(validRange);
export type AttendanceListQuery = z.output<typeof attendanceListQuery>;
export const employeeSnapshot = z.discriminatedUnion('active', [
  z.object({ active: z.literal(false) }),
  z.object({ active: z.literal(true), employeeNumber: z.string(), fullName: z.string(), department: z.string() }),
]);

export const attendanceFailures = {
  PHOTO_REQUIRED: [400, 'Upload a photo in the photo field.'],
  PHOTO_TOO_LARGE: [413, 'Photo must be no larger than 5 MiB.'],
  UNSUPPORTED_IMAGE: [415, 'Upload a valid JPEG or PNG image.'],
  ALREADY_CHECKED_IN: [409, 'You have already checked in today.'],
  CHECK_IN_REQUIRED: [409, 'Check in today before checking out.'],
  ALREADY_CHECKED_OUT: [409, 'You have already checked out today.'],
  PHOTO_MUST_BE_DISTINCT: [409, 'Use a different photo for check-out.'],
  EMPLOYEE_NOT_ELIGIBLE: [403, 'Only active employees can submit attendance.'],
  ATTENDANCE_NOT_FOUND: [404, 'Attendance record not found.'],
  EVIDENCE_NOT_FOUND: [404, 'Evidence not found.'],
  SERVICE_UNAVAILABLE: [503, 'A required service is temporarily unavailable.'],
} as const;
export type AttendanceFailure = keyof typeof attendanceFailures;
