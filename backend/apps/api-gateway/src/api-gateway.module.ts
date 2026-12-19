import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { InternalClient } from '../../../libs/common/src/rpc.js';
import { AUTH_CLIENT, AuthApiController, GatewayAuth, SessionGuard } from './auth-api.js';
import { EMPLOYEE_CLIENT, EmployeeApiController } from './employee-api.js';
import { ATTENDANCE_CLIENT, AttendanceApiController } from './attendance-api.js';
import { AttendanceMediaClient } from './attendance-media.client.js';
import { MonitoringApiController } from './monitoring-api.js';
import { ApiGatewayController } from './api-gateway.controller.js';
import { ApiGatewayService } from './api-gateway.service.js';

@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10 }])],
  controllers: [ApiGatewayController, AuthApiController, EmployeeApiController, AttendanceApiController, MonitoringApiController],
  providers: [ApiGatewayService, GatewayAuth, SessionGuard, AttendanceMediaClient, {
    provide: AUTH_CLIENT, useFactory: () => new InternalClient('AUTH', 'GATEWAY_AUTH_KEY', 4000),
  }, {
    provide: EMPLOYEE_CLIENT, useFactory: () => new InternalClient('EMPLOYEE', 'GATEWAY_EMPLOYEE_KEY', 6500),
  }, {
    provide: ATTENDANCE_CLIENT, useFactory: () => new InternalClient('ATTENDANCE', 'GATEWAY_ATTENDANCE_KEY', 4500),
  }],
})
export class ApiGatewayModule {}
