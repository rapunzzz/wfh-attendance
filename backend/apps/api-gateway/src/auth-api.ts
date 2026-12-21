import { randomUUID } from 'node:crypto';
import {
  Body, Controller, Get, HttpCode, HttpException, Inject, Injectable, Logger, Post,
  Req, SetMetadata, UseGuards,
} from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiBearerAuth, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SwaggerBody } from './swagger-body.js';
import type { Request, RequestHandler } from 'express';
import { AUTH, changePasswordInput, loginInput } from '../../../libs/contracts/src/auth.js';
import type { AuthFailure, EmployeeFailure, LoginResult, Role, UserSummary } from '../../../libs/contracts/src/auth.js';
import { InternalClient } from '../../../libs/common/src/rpc.js';

export type AuthRequest = Request & { correlationId: string; user?: UserSummary };
export const AUTH_CLIENT = Symbol('AUTH_CLIENT');
const ROLE_METADATA = Symbol('ROLES');
export const RequireRoles = (...roles: Role[]) => SetMetadata(ROLE_METADATA, roles);

const failures: Record<AuthFailure | EmployeeFailure, [number, string]> = {
  INVALID_CREDENTIALS: [401, 'Invalid email or password.'],
  INVALID_CURRENT_PASSWORD: [400, 'Current password is incorrect.'],
  UNAUTHENTICATED: [401, 'Valid credentials are required.'],
  FORBIDDEN: [403, 'Access is forbidden.'],
  VALIDATION_ERROR: [400, 'Invalid request body.'],
  SERVICE_UNAVAILABLE: [503, 'A required service is temporarily unavailable.'],
  EMPLOYEE_NOT_FOUND: [404, 'Employee not found.'],
  EMPLOYEE_NUMBER_EXISTS: [409, 'Employee number already exists.'],
  EMAIL_EXISTS: [409, 'Email already exists.'],
  EMPLOYEE_INACTIVE: [409, 'Employee is inactive.'],
  MASTER_CONFLICT: [409, 'Master data name already exists.'],
  INVALID_ASSIGNMENT: [400, 'Select an active department and matching position.'],
  INVALID_TRANSITION: [409, 'Employee status has changed. Refresh this record.'],
  PROVISIONING_INCOMPLETE: [503, 'Check the employee record before retrying account setup.'],
  DEACTIVATION_INCOMPLETE: [503, 'Account deactivation was not confirmed. Retry the same request.'],
};

export function failure(code: AuthFailure | EmployeeFailure, correlationId: string) {
  const [status, message] = failures[code];
  return new HttpException({ code, message, correlationId }, status);
}

const logger = new Logger('GatewayAuth');
export const authRequestContext: RequestHandler = (req, res, next) => {
  const correlationId = randomUUID();
  (req as AuthRequest).correlationId = correlationId;
  res.setHeader('X-Correlation-ID', correlationId);
  if (/^\/api\/(auth|employees|attendances)(?:\/|$)/.test(req.path)) {
    res.setHeader('Cache-Control', 'no-store');
    const start = performance.now();
    res.once('finish', () => logger.log({
      event: 'API_HTTP', correlationId, method: req.method,
      status: res.statusCode, durationMs: Math.round(performance.now() - start),
    }));
  }
  next();
};

function bearer(req: AuthRequest) {
  const match = /^Bearer ([A-Za-z0-9_.-]{1,2048})$/i.exec(req.headers.authorization ?? '');
  if (!match) throw failure('UNAUTHENTICATED', req.correlationId);
  return match[1];
}

@Injectable()
export class GatewayAuth {
  constructor(@Inject(AUTH_CLIENT) private readonly client: InternalClient) {}

  async call<T>(pattern: string, input: unknown, correlationId: string) {
    try {
      return await this.client.call<T>(pattern, input, correlationId);
    } catch (error) {
      const code = (error as { code?: unknown } | undefined)?.code;
      if (code === 'INVALID_CREDENTIALS' || code === 'UNAUTHENTICATED' ||
          (code === 'INVALID_CURRENT_PASSWORD' && pattern === AUTH.changePassword) ||
          (code === 'FORBIDDEN' && (pattern === AUTH.validate || pattern === AUTH.changePassword))) throw failure(code, correlationId);
      throw failure('SERVICE_UNAVAILABLE', correlationId);
    }
  }
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(@Inject(GatewayAuth) private readonly auth: GatewayAuth, @Inject(Reflector) private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<AuthRequest>();
    const user = await this.auth.call<UserSummary>(AUTH.validate, { token: bearer(req) }, req.correlationId);
    const roles = this.reflector.getAllAndOverride<Role[]>(ROLE_METADATA, [context.getHandler(), context.getClass()]);
    if (roles && !roles.includes(user.role)) throw failure('FORBIDDEN', req.correlationId);
    req.user = user;
    return true;
  }
}

@ApiTags('Auth')
@Controller('auth')
export class AuthApiController {
  constructor(@Inject(GatewayAuth) private readonly auth: GatewayAuth) {}

  @Post('login')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @SwaggerBody(loginInput)
  @ApiResponse({ status: 200, description: 'Returns accessToken, tokenType, expiresIn and user' })
  login(@Body() body: unknown, @Req() req: AuthRequest) {
    const input = loginInput.safeParse(body);
    if (!input.success) throw failure('VALIDATION_ERROR', req.correlationId);
    return this.auth.call<LoginResult>(AUTH.login, input.data, req.correlationId);
  }

  @Get('me')
  @ApiBearerAuth()
  @UseGuards(SessionGuard)
  @RequireRoles('HR_ADMIN', 'EMPLOYEE')
  me(@Req() req: AuthRequest) {
    return req.user;
  }

  @Post('logout')
  @ApiBearerAuth()
  @HttpCode(204)
  async logout(@Req() req: AuthRequest) {
    await this.auth.call(AUTH.logout, { token: bearer(req) }, req.correlationId);
  }

  @Post('change-password')
  @ApiBearerAuth()
  @SwaggerBody(changePasswordInput)
  @HttpCode(204)
  @UseGuards(ThrottlerGuard)
  async changePassword(@Body() body: unknown, @Req() req: AuthRequest) {
    const token = bearer(req);
    const input = changePasswordInput.safeParse(body);
    if (!input.success) throw failure('VALIDATION_ERROR', req.correlationId);
    await this.auth.call(AUTH.changePassword, { token, ...input.data }, req.correlationId);
  }
}
