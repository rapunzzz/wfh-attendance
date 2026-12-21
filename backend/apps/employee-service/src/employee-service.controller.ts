import { Controller, Inject, Logger } from '@nestjs/common';
import { MessagePattern, Payload, RpcException } from '@nestjs/microservices';
import { z } from 'zod';
import { EMPLOYEE_ELIGIBILITY, eligibilityInput } from '../../../libs/contracts/src/auth.js';
import { ATTENDANCE } from '../../../libs/contracts/src/attendance.js';
import { EMPLOYEE, createEmployee, employeeId, employeePage, hrActor, updateEmployee, credentialAction, masterPage, masterSave, overviewQuery } from '../../../libs/contracts/src/employee.js';
import { secret } from '../../../libs/common/src/config.js';
import { internalRequest, rpcFailure } from '../../../libs/common/src/rpc.js';
import { EmployeeServiceService } from './employee-service.service.js';

@Controller()
export class EmployeeServiceController {
  private readonly authKey = secret('AUTH_EMPLOYEE_KEY');
  private readonly gatewayKey = secret('GATEWAY_EMPLOYEE_KEY');
  private readonly attendanceKey = secret('ATTENDANCE_EMPLOYEE_KEY');
  private readonly logger = new Logger(EmployeeServiceController.name);

  constructor(@Inject(EmployeeServiceService) private readonly employee: EmployeeServiceService) {}

  @MessagePattern(ATTENDANCE.employeeSnapshot)
  async attendanceSnapshot(@Payload() raw: unknown) {
    const { input, correlationId } = internalRequest(raw, this.attendanceKey, eligibilityInput);
    try {
      return await this.employee.attendanceSnapshot(input.employeeId);
    } catch {
      this.logger.warn({ event: 'EMPLOYEE_SNAPSHOT_FAILED', correlationId });
      throw rpcFailure('SERVICE_UNAVAILABLE');
    }
  }

  @MessagePattern(EMPLOYEE.list)
  list(@Payload() raw: unknown) {
    return this.hr(EMPLOYEE.list, raw, employeePage, q => this.employee.list(q));
  }

  @MessagePattern(EMPLOYEE.credentials)
  credentials(@Payload() raw:unknown){return this.hr(EMPLOYEE.credentials,raw,credentialAction,(q,actor)=>this.employee.credentials(q.employeeId,q.action,actor));}
  @MessagePattern(EMPLOYEE.masterList)
  masterList(@Payload() raw:unknown){return this.hr(EMPLOYEE.masterList,raw,masterPage,q=>this.employee.catalog.list(q));}
  @MessagePattern(EMPLOYEE.masterSave)
  masterSave(@Payload() raw:unknown){return this.hr(EMPLOYEE.masterSave,raw,masterSave,q=>this.employee.catalog.save(q));}
  @MessagePattern(EMPLOYEE.overview)
  overview(@Payload() raw:unknown){return this.hr(EMPLOYEE.overview,raw,overviewQuery,q=>this.employee.catalog.overview(q));}

  @MessagePattern(EMPLOYEE.get)
  get(@Payload() raw: unknown) {
    return this.hr(EMPLOYEE.get, raw, employeeId, (input) => this.employee.get(input.employeeId));
  }

  @MessagePattern(EMPLOYEE.create)
  create(@Payload() raw: unknown) {
    return this.hr(EMPLOYEE.create, raw, createEmployee, (input, actor) => this.employee.create(input, actor));
  }

  @MessagePattern(EMPLOYEE.update)
  update(@Payload() raw: unknown) {
    return this.hr(EMPLOYEE.update, raw, employeeId.extend({ changes: updateEmployee }),
      (input, actor) => this.employee.update(input.employeeId, input.changes, actor));
  }

  @MessagePattern(EMPLOYEE.deactivate)
  deactivate(@Payload() raw: unknown) {
    return this.hr(EMPLOYEE.deactivate, raw, employeeId, async (input, actor) => {
      await this.employee.deactivate(input.employeeId, actor);
      return { ok: true };
    });
  }

  private async hr<T, R>(operation: string, raw: unknown, schema: z.ZodType<T>,
    action: (input: T, actor: { id: string; correlationId: string }) => Promise<R>) {
    const { input: request, correlationId } = internalRequest(raw, this.gatewayKey, z.object({ actor: z.unknown(), data: schema }).strict());
    const actor = hrActor.safeParse(request.actor);
    if (!actor.success) throw rpcFailure('FORBIDDEN');
    const start = performance.now();
    let outcome = 'success';
    try {
      return await action(request.data, { id: actor.data.id, correlationId });
    } catch (error) {
      outcome = 'failed';
      throw error instanceof RpcException ? error : rpcFailure('SERVICE_UNAVAILABLE');
    } finally {
      this.logger.log({ event: 'EMPLOYEE_RPC', operation, correlationId, outcome, durationMs: Math.round(performance.now() - start) });
    }
  }

  @MessagePattern(EMPLOYEE_ELIGIBILITY)
  async eligibility(@Payload() raw: unknown) {
    const { input, correlationId } = internalRequest(raw, this.authKey, eligibilityInput);
    const start = performance.now();
    let outcome = 'success';
    try {
      return await this.employee.eligibility(input.employeeId);
    } catch {
      outcome = 'failed';
      throw rpcFailure('SERVICE_UNAVAILABLE');
    } finally {
      this.logger.log({ event: 'EMPLOYEE_ELIGIBILITY_RPC', correlationId, outcome, durationMs: Math.round(performance.now() - start) });
    }
  }
}
