import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { InternalClient } from '../../../libs/common/src/rpc.js';
import { AUTH_CLIENT, AuthApiController, GatewayAuth, SessionGuard } from './auth-api.js';
import { EMPLOYEE_CLIENT, EmployeeApiController } from './employee-api.js';
import { ApiGatewayController } from './api-gateway.controller.js';
import { ApiGatewayService } from './api-gateway.service.js';

@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10 }])],
  controllers: [ApiGatewayController, AuthApiController, EmployeeApiController],
  providers: [ApiGatewayService, GatewayAuth, SessionGuard, {
    provide: AUTH_CLIENT, useFactory: () => new InternalClient('AUTH', 'GATEWAY_AUTH_KEY', 4000),
  }, {
    provide: EMPLOYEE_CLIENT, useFactory: () => new InternalClient('EMPLOYEE', 'GATEWAY_EMPLOYEE_KEY', 6500),
  }],
})
export class ApiGatewayModule {}
