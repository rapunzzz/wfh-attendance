import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { InternalClient } from '../../../libs/common/src/rpc.js';
import { AUTH_CLIENT, AuthApiController, GatewayAuth, SessionGuard } from './auth-api.js';
import { ApiGatewayController } from './api-gateway.controller.js';
import { ApiGatewayService } from './api-gateway.service.js';

@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10 }])],
  controllers: [ApiGatewayController, AuthApiController],
  providers: [ApiGatewayService, GatewayAuth, SessionGuard, {
    provide: AUTH_CLIENT, useFactory: () => new InternalClient('AUTH', 'GATEWAY_AUTH_KEY', 4000),
  }],
})
export class ApiGatewayModule {}
