import { Controller, Inject, Logger } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { EMPLOYEE_ELIGIBILITY, eligibilityInput } from '../../../libs/contracts/src/auth.js';
import { secret } from '../../../libs/common/src/config.js';
import { internalRequest, rpcFailure } from '../../../libs/common/src/rpc.js';
import { EmployeeServiceService } from './employee-service.service.js';

@Controller()
export class EmployeeServiceController {
  private readonly authKey = secret('AUTH_EMPLOYEE_KEY');
  private readonly logger = new Logger(EmployeeServiceController.name);

  constructor(@Inject(EmployeeServiceService) private readonly employee: EmployeeServiceService) {}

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
