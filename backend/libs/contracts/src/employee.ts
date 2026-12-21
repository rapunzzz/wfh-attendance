import { z } from 'zod';
import { email, id } from './auth.js';

export const EMPLOYEE = {
  list: 'employee.list', get: 'employee.get', create: 'employee.create',
  update: 'employee.update', deactivate: 'employee.deactivate',
  credentials:'employee.credentials', masterList:'employee.master.list', masterSave:'employee.master.save', overview:'employee.overview',
} as const;
export const employeeProfile = z.object({
  fullName: z.string().trim().min(1).max(120),
  departmentId: id,
  positionId: id,
  joinedAt: z.iso.date(),
}).strict();
export const createEmployee = employeeProfile.extend({
  email,
});
export const updateEmployee = employeeProfile.partial().refine((data) => Object.keys(data).length > 0);
export const employeeId = z.object({ employeeId: id }).strict();
export const hrActor = z.object({ id, role: z.literal('HR_ADMIN') }).strict();
export const paging = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict();
export const employeePage = paging.extend({search:z.string().trim().max(120).optional(),departmentId:id.optional(),positionId:id.optional(),status:z.enum(['PENDING','ACTIVE','INACTIVE']).optional(),sort:z.enum(['employeeNumber','fullName','department','position','employmentStatus','joinedAt']).default('employeeNumber'),direction:z.enum(['asc','desc']).default('asc')});
export const credentialAction = employeeId.extend({action:z.enum(['activate','reset-password'])});
export const masterKind = z.enum(['departments','positions']);
export const masterPage = paging.extend({kind:masterKind,search:z.string().trim().max(100).optional(),active:z.enum(['true','false']).optional(),departmentId:id.optional()});
export const masterFields = z.object({name:z.string().trim().min(1).max(100),departmentId:id.optional(),active:z.boolean()}).strict();
export const masterSave = z.object({kind:masterKind,id:id.optional(),values:masterFields}).strict();
export const overviewQuery = z.object({departmentId:id.optional()}).strict();
