import { Controller, HttpCode, HttpException, Inject, Injectable, Logger, Post, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { MessagePattern, Payload, RpcException } from '@nestjs/microservices';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { z } from 'zod';
import { ATTENDANCE, attendanceActor, attendanceFailures, photoUploadOptions } from '../../../libs/contracts/src/attendance.js';
import type { AttendanceAction, AttendanceActor, AttendanceFailure } from '../../../libs/contracts/src/attendance.js';
import { secret } from '../../../libs/common/src/config.js';
import { internalRequest, matchesInternalKey, rpcFailure } from '../../../libs/common/src/rpc.js';
import { AttendanceServiceService } from './attendance-service.service.js';

type InternalRequest = Request & { attendanceActor: AttendanceActor; correlationId: string };

@Injectable()
export class AttendanceUploadGuard implements CanActivate {
  private readonly key = secret('GATEWAY_ATTENDANCE_KEY');

  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<InternalRequest>();
    if (!matchesInternalKey(req.headers['x-internal-key'], this.key)) return false;
    const actor = attendanceActor.safeParse({ employeeId: req.headers['x-employee-id'], role: req.headers['x-actor-role'] });
    const correlation = z.uuid().safeParse(req.headers['x-correlation-id']);
    if (!actor.success || !correlation.success) return false;
    req.attendanceActor = actor.data;
    req.correlationId = correlation.data;
    return true;
  }
}

@Controller()
export class AttendanceServiceController {
  private readonly key = secret('GATEWAY_ATTENDANCE_KEY');
  private readonly logger = new Logger(AttendanceServiceController.name);

  constructor(@Inject(AttendanceServiceService) private readonly attendance: AttendanceServiceService) {}

  @MessagePattern(ATTENDANCE.today)
  today(@Payload() raw: unknown) {
    const { input, correlationId } = internalRequest(raw, this.key, attendanceActor);
    return this.run('today', correlationId, () => this.attendance.today(input.employeeId, correlationId));
  }

  @Post('internal/attendance/check-in')
  @UseGuards(AttendanceUploadGuard)
  @UseInterceptors(FileInterceptor('photo', photoUploadOptions))
  checkIn(@Req() req: InternalRequest, @UploadedFile() file?: { buffer: Buffer }) {
    return this.upload('check-in', req, file?.buffer);
  }

  @Post('internal/attendance/check-out')
  @HttpCode(200)
  @UseGuards(AttendanceUploadGuard)
  @UseInterceptors(FileInterceptor('photo', photoUploadOptions))
  checkOut(@Req() req: InternalRequest, @UploadedFile() file?: { buffer: Buffer }) {
    return this.upload('check-out', req, file?.buffer);
  }

  private async upload(action: AttendanceAction, req: InternalRequest, buffer?: Buffer) {
    try {
      return await this.run(action, req.correlationId,
        () => this.attendance.submit(action, req.attendanceActor.employeeId, buffer, req.correlationId));
    } catch (error) {
      const code = error instanceof RpcException ? (error.getError() as { code?: AttendanceFailure }).code : undefined;
      const [status, message] = code ? attendanceFailures[code] : attendanceFailures.SERVICE_UNAVAILABLE;
      throw new HttpException({ code: code ?? 'SERVICE_UNAVAILABLE', message, correlationId: req.correlationId }, status);
    }
  }

  private async run<T>(operation: string, correlationId: string, action: () => Promise<T>) {
    const start = performance.now();
    let outcome = 'success';
    try {
      return await action();
    } catch (error) {
      outcome = 'failed';
      throw error instanceof RpcException ? error : rpcFailure('SERVICE_UNAVAILABLE');
    } finally {
      this.logger.log({ event: 'ATTENDANCE_REQUEST', operation, outcome, correlationId, durationMs: Math.round(performance.now() - start) });
    }
  }
}
