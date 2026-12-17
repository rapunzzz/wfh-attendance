import { z } from 'zod';
import { email, id, password } from './auth.js';

export const EMPLOYEE = {
  list: 'employee.list', get: 'employee.get', create: 'employee.create',
  update: 'employee.update', deactivate: 'employee.deactivate',
} as const;
export const employeeProfile = z.object({
  fullName: z.string().trim().min(1).max(120),
  department: z.string().trim().min(1).max(100),
  position: z.string().trim().min(1).max(100),
  joinedAt: z.iso.date(),
}).strict();
export const createEmployee = employeeProfile.extend({
  employeeNumber: z.string().trim().regex(/^[a-z0-9][a-z0-9_-]{0,29}$/i).transform((value) => value.toUpperCase()),
  email, initialPassword: password.min(12),
});
export const updateEmployee = employeeProfile.partial().refine((data) => Object.keys(data).length > 0);
export const employeeId = z.object({ employeeId: id }).strict();
export const hrActor = z.object({ id, role: z.literal('HR_ADMIN') }).strict();
export const employeePage = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict();
