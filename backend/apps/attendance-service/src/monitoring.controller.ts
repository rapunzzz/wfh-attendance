import { Controller, Get, Header, HttpException, Inject, Logger, Param, Req, StreamableFile } from '@nestjs/common';
import { MessagePattern, Payload, RpcException } from '@nestjs/microservices';
import type { Request } from 'express';
import { z } from 'zod';
import {
  ATTENDANCE, attendanceFailures, attendanceHistoryQuery, attendanceListQuery, attendanceRecordId, attendanceRuleInput, evidenceEvent, monitoringActor,
} from '../../../libs/contracts/src/attendance.js';
import { secret } from '../../../libs/common/src/config.js';
import { internalRequest, matchesInternalKey, rpcFailure } from '../../../libs/common/src/rpc.js';
import { MonitoringService } from './monitoring.service.js';
const hrActor=z.object({role:z.literal('HR_ADMIN'),employeeId:z.null()}).strict();

@Controller()
export class MonitoringController {
  private readonly key = secret('GATEWAY_ATTENDANCE_KEY');
  private readonly logger = new Logger(MonitoringController.name);

  constructor(@Inject(MonitoringService) private readonly monitoring: MonitoringService) {}

  @MessagePattern(ATTENDANCE.rules)
  rules(@Payload() raw:unknown) {
    internalRequest(raw,this.key,z.object({actor:hrActor}).strict());
    return this.run(()=>this.monitoring.rules());
  }

  @MessagePattern(ATTENDANCE.saveRule)
  saveRule(@Payload() raw:unknown) {
    const {input}=internalRequest(raw,this.key,z.object({actor:hrActor,rule:attendanceRuleInput}).strict());
    return this.run(()=>this.monitoring.saveRule(input.rule));
  }

  @MessagePattern(ATTENDANCE.lateness)
  lateness(@Payload() raw:unknown) {
    const {input}=internalRequest(raw,this.key,z.object({actor:hrActor,query:attendanceListQuery}).strict());
    return this.run(()=>this.monitoring.lateness(input.actor,input.query));
  }

  @MessagePattern(ATTENDANCE.list)
  list(@Payload() raw: unknown) {
    const { input } = internalRequest(raw, this.key, z.object({ actor: monitoringActor, query: attendanceListQuery }).strict());
    return this.run(() => this.monitoring.list(input.actor, input.query, 'all'));
  }

  @MessagePattern(ATTENDANCE.history)
  history(@Payload() raw: unknown) {
    const { input } = internalRequest(raw, this.key, z.object({ actor: monitoringActor, query: attendanceHistoryQuery }).strict());
    return this.run(() => this.monitoring.list(input.actor, input.query, 'self'));
  }

  @MessagePattern(ATTENDANCE.detail)
  detail(@Payload() raw: unknown) {
    const { input } = internalRequest(raw, this.key, attendanceRecordId.extend({ actor: monitoringActor }));
    return this.run(() => this.monitoring.detail(input.actor, input.attendanceId));
  }

  @Get('internal/attendance/:attendanceId/evidence/:event')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async evidence(@Req() req: Request, @Param() params: unknown) {
    if (!matchesInternalKey(req.headers['x-internal-key'], this.key)) throw new HttpException('Forbidden', 403);
    const actor = monitoringActor.safeParse({ role: req.headers['x-actor-role'], employeeId: req.headers['x-employee-id'] ?? null });
    const correlationId = z.uuid().safeParse(req.headers['x-correlation-id']);
    if (!actor.success || !correlationId.success) throw new HttpException('Forbidden', 403);
    const input = attendanceRecordId.extend({ event: evidenceEvent }).safeParse(params);
    if (!input.success) throw new HttpException('Invalid evidence request.', 400);
    try {
      const { stream, size } = await this.monitoring.evidence(actor.data, input.data.attendanceId, input.data.event, correlationId.data);
      return new StreamableFile(stream, { type: 'image/jpeg', length: size }).setErrorHandler((_error, res) => {
        this.logger.warn({ event: 'EVIDENCE_STREAM_FAILED', correlationId: correlationId.data });
        if (!res.destroyed) res.destroy?.();
      });
    } catch (error) {
      const code = error instanceof RpcException && (error.getError() as { code?: string }).code === 'EVIDENCE_NOT_FOUND'
        ? 'EVIDENCE_NOT_FOUND' : 'SERVICE_UNAVAILABLE';
      const [status, message] = attendanceFailures[code];
      throw new HttpException({ code, message, correlationId: correlationId.data }, status);
    }
  }

  private async run<T>(operation: () => Promise<T>) {
    try {
      return await operation();
    } catch (error) {
      throw error instanceof RpcException ? error : rpcFailure('SERVICE_UNAVAILABLE');
    }
  }
}
