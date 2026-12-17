import { randomUUID } from 'node:crypto';
import { Controller, Inject, Injectable } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { MessagePattern, Payload, RpcException } from '@nestjs/microservices';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { EntityManager } from 'typeorm';
import { AUTH, eligibilityInput, provisionInput } from '../../../libs/contracts/src/auth.js';
import { secret } from '../../../libs/common/src/config.js';
import { internalRequest, rpcFailure } from '../../../libs/common/src/rpc.js';

@Injectable()
export class EmployeeAccounts {
  constructor(@InjectDataSource() private readonly db: DataSource, @Inject(PasswordHasher) private readonly hasher: PasswordHasher) {}

  async provision(employeeId: string, email: string, initialPassword: string) {
    const [existing] = await this.db.query<{ email: string }[]>(
      "SELECT email FROM users WHERE employee_id = ? AND role = 'EMPLOYEE'", [employeeId]);
    const hash = existing ? null : await this.hasher.hash(initialPassword);
    await this.db.transaction(async (tx) => {
      if (await this.lockLifecycle(tx, employeeId)) throw rpcFailure('EMPLOYEE_INACTIVE');
      const [account] = await tx.query<{ email: string; role: string }[]>(
        'SELECT email, role FROM users WHERE employee_id = ?', [employeeId]);
      if (account) {
        if (account.email !== email || account.role !== 'EMPLOYEE') throw rpcFailure('EMAIL_EXISTS');
        return;
      }
      if (!hash) throw rpcFailure('SERVICE_UNAVAILABLE');
      try {
        await tx.query(`INSERT INTO users (id, employee_id, email, password_hash, role, is_active)
          VALUES (?, ?, ?, ?, 'EMPLOYEE', FALSE)`, [randomUUID(), employeeId, email, hash]);
      } catch (error) {
        if ((error as { driverError?: { code?: string } }).driverError?.code === 'ER_DUP_ENTRY') throw rpcFailure('EMAIL_EXISTS');
        throw error;
      }
    });
  }

  async enable(employeeId: string) {
    await this.db.transaction(async (tx) => {
      if (await this.lockLifecycle(tx, employeeId)) throw rpcFailure('EMPLOYEE_INACTIVE');
      const [user] = await tx.query<{ id: string }[]>(
        "SELECT id FROM users WHERE employee_id = ? AND role = 'EMPLOYEE'", [employeeId]);
      if (!user) throw rpcFailure('SERVICE_UNAVAILABLE');
      await tx.query('UPDATE users SET is_active = TRUE WHERE id = ?', [user.id]);
    });
  }

  async disable(employeeId: string) {
    await this.db.transaction(async (tx) => {
      await this.lockLifecycle(tx, employeeId);
      await tx.query('UPDATE employee_account_lifecycle SET disabled = TRUE WHERE employee_id = ?', [employeeId]);
      const [user] = await tx.query<{ id: string }[]>(
        "SELECT id FROM users WHERE employee_id = ? AND role = 'EMPLOYEE' FOR UPDATE", [employeeId]);
      if (!user) return;
      await tx.query('UPDATE users SET is_active = FALSE WHERE id = ?', [user.id]);
      await tx.query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP(3) WHERE user_id = ? AND revoked_at IS NULL', [user.id]);
    });
  }

  // A terminal marker also blocks delayed provisioning requests for employees without an account yet.
  private async lockLifecycle(tx: EntityManager, employeeId: string) {
    await tx.query(`INSERT INTO employee_account_lifecycle (employee_id) VALUES (?)
      ON DUPLICATE KEY UPDATE employee_id = employee_id`, [employeeId]);
    const [state] = await tx.query<{ disabled: number }[]>(
      'SELECT disabled FROM employee_account_lifecycle WHERE employee_id = ? FOR UPDATE', [employeeId]);
    return Boolean(state?.disabled);
  }
}

@Controller()
export class EmployeeAccountsController {
  private readonly key = secret('EMPLOYEE_AUTH_KEY');

  constructor(@Inject(EmployeeAccounts) private readonly accounts: EmployeeAccounts) {}

  @MessagePattern(AUTH.provision)
  provision(@Payload() raw: unknown) {
    const { input } = internalRequest(raw, this.key, provisionInput);
    return this.run(() => this.accounts.provision(input.employeeId, input.email, input.initialPassword));
  }

  @MessagePattern(AUTH.enable)
  enable(@Payload() raw: unknown) {
    const { input } = internalRequest(raw, this.key, eligibilityInput);
    return this.run(() => this.accounts.enable(input.employeeId));
  }

  @MessagePattern(AUTH.disable)
  disable(@Payload() raw: unknown) {
    const { input } = internalRequest(raw, this.key, eligibilityInput);
    return this.run(() => this.accounts.disable(input.employeeId));
  }

  private async run(action: () => Promise<void>) {
    try {
      await action();
      return { ok: true };
    } catch (error) {
      throw error instanceof RpcException ? error : rpcFailure('SERVICE_UNAVAILABLE');
    }
  }
}
