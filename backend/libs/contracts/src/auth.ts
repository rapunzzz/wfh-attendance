import { z } from 'zod';

export const AUTH = {
  login: 'auth.login',
  validate: 'auth.session.validate',
  logout: 'auth.logout',
  changePassword: 'auth.password.change',
  provision: 'auth.account.provision',
  enable: 'auth.account.enable',
  disable: 'auth.account.disable',
  issue: 'auth.account.issue',
} as const;

export const EMPLOYEE_ELIGIBILITY = 'employee.eligibility.get';
export const id = z.uuid();
export const email = z.string().trim().max(254).email().transform((value) => value.toLowerCase());
export const password = z.string().min(1).max(256);
export const loginInput = z.object({ email, password }).strict();
export const tokenInput = z.object({ token: z.string().min(1).max(2048) }).strict();
export const changePasswordInput = z.object({ currentPassword: password, newPassword: password.min(12) }).strict()
  .refine(({ currentPassword, newPassword }) => currentPassword !== newPassword);
export const changePasswordRpcInput = tokenInput.extend({
  currentPassword: password, newPassword: password.min(12),
}).refine(({ currentPassword, newPassword }) => currentPassword !== newPassword);
export const eligibilityInput = z.object({ employeeId: id }).strict();

export const provisionInput = eligibilityInput.extend({ email, initialPassword: password.min(12) });
export type Role = 'HR_ADMIN' | 'EMPLOYEE';
export type UserSummary = { id: string; email: string; role: Role; employeeId: string | null; mustChangePassword?: boolean };
export type LoginResult = { accessToken: string; tokenType: 'Bearer'; expiresIn: number; user: UserSummary };
export type AuthFailure = 'INVALID_CREDENTIALS' | 'INVALID_CURRENT_PASSWORD' | 'UNAUTHENTICATED' | 'FORBIDDEN' | 'VALIDATION_ERROR' | 'SERVICE_UNAVAILABLE';
export type EmployeeFailure = 'EMPLOYEE_NOT_FOUND' | 'EMPLOYEE_NUMBER_EXISTS' | 'EMAIL_EXISTS' | 'EMPLOYEE_INACTIVE' | 'PROVISIONING_INCOMPLETE' | 'DEACTIVATION_INCOMPLETE' | 'INVALID_ASSIGNMENT' | 'MASTER_CONFLICT' | 'INVALID_TRANSITION';
