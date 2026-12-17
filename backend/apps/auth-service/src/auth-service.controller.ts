import { Controller, Inject, Logger } from '@nestjs/common';
import { MessagePattern, Payload, RpcException } from '@nestjs/microservices';
import { z } from 'zod';
import { AUTH, changePasswordRpcInput, loginInput, tokenInput } from '../../../libs/contracts/src/auth.js';
import { secret } from '../../../libs/common/src/config.js';
import { internalRequest, rpcFailure } from '../../../libs/common/src/rpc.js';
import { AuthServiceService } from './auth-service.service.js';

@Controller()
export class AuthServiceController {
  private readonly gatewayKey = secret('GATEWAY_AUTH_KEY');
  private readonly logger = new Logger(AuthServiceController.name);

  constructor(@Inject(AuthServiceService) private readonly auth: AuthServiceService) {}

  @MessagePattern(AUTH.login)
  login(@Payload() raw: unknown) {
    return this.execute(AUTH.login, raw, loginInput, (input, correlationId) => this.auth.login(input.email, input.password, correlationId));
  }

  @MessagePattern(AUTH.validate)
  validate(@Payload() raw: unknown) {
    return this.execute(AUTH.validate, raw, tokenInput, (input, correlationId) => this.auth.validate(input.token, correlationId));
  }

  @MessagePattern(AUTH.logout)
  logout(@Payload() raw: unknown) {
    return this.execute(AUTH.logout, raw, tokenInput, async (input, correlationId) => {
      await this.auth.logout(input.token, correlationId);
      return { revoked: true };
    });
  }

  @MessagePattern(AUTH.changePassword)
  changePassword(@Payload() raw: unknown) {
    return this.execute(AUTH.changePassword, raw, changePasswordRpcInput, async (input, correlationId) => {
      await this.auth.changePassword(input.token, input.currentPassword, input.newPassword, correlationId);
      return { changed: true };
    });
  }

  private async execute<T, R>(operation: string, raw: unknown, schema: z.ZodType<T>, handler: (input: T, correlationId: string) => Promise<R>) {
    const { input, correlationId } = internalRequest(raw, this.gatewayKey, schema);
    const start = performance.now();
    let outcome = 'success';
    try {
      return await handler(input, correlationId);
    } catch (error) {
      outcome = 'failed';
      throw error instanceof RpcException ? error : rpcFailure('SERVICE_UNAVAILABLE');
    } finally {
      this.logger.log({ event: 'AUTH_RPC', operation, correlationId, outcome, durationMs: Math.round(performance.now() - start) });
    }
  }
}
