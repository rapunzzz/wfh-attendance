import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { InjectDataSource } from '@nestjs/typeorm';
import { SignJWT, jwtVerify } from 'jose';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import type { LoginResult, Role, UserSummary } from '../../../libs/contracts/src/auth.js';
import { EMPLOYEE_ELIGIBILITY, id } from '../../../libs/contracts/src/auth.js';
import { secret } from '../../../libs/common/src/config.js';
import { InternalClient, rpcFailure } from '../../../libs/common/src/rpc.js';

export const EMPLOYEE_CLIENT = Symbol('EMPLOYEE_CLIENT');
const lifetimeSeconds = 900;
const issuer = 'wfh-auth';
const audience = 'wfh-api';

type Account = { id: string; email: string; role: Role; employee_id: string | null; is_active: 0 | 1; must_change_password: number };
type LoginAccount = Account & { password_hash: string };
const claims = z.object({ sub: id, sid: id, exp: z.number().int() });
const eligibility = z.object({ active: z.boolean() });

@Injectable()
export class AuthServiceService {
  private readonly key = Buffer.from(secret('JWT_SECRET'));
  private readonly logger = new Logger(AuthServiceService.name);

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @Inject(EMPLOYEE_CLIENT) private readonly employee: InternalClient,
    @Inject(PasswordHasher) private readonly hasher: PasswordHasher,
  ) {}

  async login(email: string, password: string, correlationId: string): Promise<LoginResult> {
    const [account] = await this.db.query<LoginAccount[]>(
      'SELECT id, email, role, employee_id, is_active, must_change_password, password_hash FROM users WHERE email = ?',
      [email],
    );
    const passwordMatches = await this.hasher.verify(password, account?.password_hash);
    let allowed = false;
    if (passwordMatches && account?.is_active) {
      try {
        allowed = await this.isEligible(account, correlationId);
      } catch (error) {
        await this.audit('LOGIN', 'UNAVAILABLE', correlationId, account.id);
        throw error;
      }
    }
    if (!allowed || !account) {
      await this.audit('LOGIN', 'REJECTED', correlationId, account?.id);
      throw rpcFailure('INVALID_CREDENTIALS');
    }

    const sid = randomUUID();
    const now = Math.floor(Date.now() / 1000);
    const exp = now + lifetimeSeconds;
    const accessToken = await new SignJWT({ sid })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(account.id).setIssuer(issuer).setAudience(audience)
      .setIssuedAt(now).setExpirationTime(exp).sign(this.key);
    await this.db.transaction(async (tx) => {
      const [current] = await tx.query<LoginAccount[]>(
        'SELECT password_hash, is_active FROM users WHERE id = ? FOR UPDATE', [account.id],
      );
      if (!current?.is_active || current.password_hash !== account.password_hash) {
        throw rpcFailure('INVALID_CREDENTIALS');
      }
      await tx.query('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)',
        [sid, account.id, new Date(exp * 1000)]);
    });
    await this.audit('LOGIN', 'SUCCESS', correlationId, account.id);
    return { accessToken, tokenType: 'Bearer', expiresIn: lifetimeSeconds, user: this.summary(account) };
  }

  async validate(token: string, correlationId: string): Promise<UserSummary> {
    const { account } = await this.activeSession(token);
    if (account.must_change_password) throw rpcFailure('FORBIDDEN');
    if (!(await this.isEligible(account, correlationId))) throw rpcFailure('FORBIDDEN');
    return this.summary(account);
  }

  async logout(token: string, correlationId: string): Promise<void> {
    const { account, sid } = await this.activeSession(token);
    await this.db.query(
      'UPDATE sessions SET revoked_at = UTC_TIMESTAMP(3) WHERE id = ? AND user_id = ? AND revoked_at IS NULL',
      [sid, account.id],
    );
    await this.audit('LOGOUT', 'SUCCESS', correlationId, account.id);
  }

  async changePassword(token: string, currentPassword: string, newPassword: string, correlationId: string) {
    const { account, sid } = await this.activeSession(token);
    if (!(await this.isEligible(account, correlationId))) throw rpcFailure('FORBIDDEN');

    const [user] = await this.db.query<Pick<LoginAccount, 'password_hash'>[]>(
      'SELECT password_hash FROM users WHERE id = ?', [account.id],
    );
    if (!user || !(await this.hasher.verify(currentPassword, user.password_hash))) {
      throw rpcFailure('INVALID_CURRENT_PASSWORD');
    }
    const hash = await this.hasher.hash(newPassword);

    await this.db.transaction(async (tx) => {
      const [current] = await tx.query<Pick<LoginAccount, 'password_hash' | 'is_active'>[]>(
        'SELECT password_hash, is_active FROM users WHERE id = ? FOR UPDATE', [account.id],
      );
      if (!current?.is_active || current.password_hash !== user.password_hash) throw rpcFailure('UNAUTHENTICATED');
      const [session] = await tx.query<{ id: string }[]>(`
        SELECT id FROM sessions WHERE id = ? AND user_id = ? AND revoked_at IS NULL
          AND expires_at > UTC_TIMESTAMP(3) FOR UPDATE
      `, [sid, account.id]);
      if (!session) throw rpcFailure('UNAUTHENTICATED');

      await tx.query('UPDATE users SET password_hash = ?, must_change_password=FALSE WHERE id = ?', [hash, account.id]);
      await tx.query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP(3) WHERE user_id = ? AND revoked_at IS NULL',
        [account.id]);
    });
  }

  private async activeSession(token: string) {
    const { sub, sid } = await this.verify(token);
    const [account] = await this.db.query<Account[]>(`
      SELECT u.id, u.email, u.role, u.employee_id, u.is_active, u.must_change_password FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND s.user_id = ? AND s.revoked_at IS NULL AND s.expires_at > UTC_TIMESTAMP(3)
    `, [sid, sub]);
    if (!account?.is_active) throw rpcFailure('UNAUTHENTICATED');
    return { account, sid };
  }

  private async verify(token: string) {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        algorithms: ['HS256'], issuer, audience, typ: 'JWT',
      });
      return claims.parse(payload);
    } catch {
      throw rpcFailure('UNAUTHENTICATED');
    }
  }

  private async isEligible(account: Account, correlationId: string) {
    if (account.role === 'HR_ADMIN') return account.employee_id === null;
    if (account.role !== 'EMPLOYEE' || !account.employee_id) return false;
    try {
      const result = await this.employee.call<unknown>(EMPLOYEE_ELIGIBILITY, { employeeId: account.employee_id }, correlationId);
      return eligibility.parse(result).active;
    } catch {
      throw rpcFailure('SERVICE_UNAVAILABLE');
    }
  }

  private summary(account: Account): UserSummary {
    return { id: account.id, email: account.email, role: account.role, employeeId: account.employee_id, ...(account.must_change_password ? { mustChangePassword: true } : {}) };
  }

  private async audit(action: 'LOGIN' | 'LOGOUT', outcome: 'SUCCESS' | 'REJECTED' | 'UNAVAILABLE', correlationId: string, actorId?: string) {
    try {
      await this.db.query('INSERT INTO auth_audit (id, actor_id, correlation_id, action, outcome) VALUES (?, ?, ?, ?, ?)',
        [randomUUID(), actorId ?? null, correlationId, action, outcome]);
    } catch {
      this.logger.warn({ event: 'AUTH_AUDIT_WRITE_FAILED', correlationId, action });
    }
  }
}
