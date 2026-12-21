import { Body, Controller, Get, Put, HttpException, Inject, Param, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { pipeline } from 'node:stream/promises';
import type { Response } from 'express';
import type { z } from 'zod';
import {
  ATTENDANCE, MAX_PHOTO_BYTES, attendanceHistoryQuery, attendanceListQuery, attendanceRecordId, attendanceRuleInput, evidenceEvent, monitoringActor,
} from '../../../libs/contracts/src/attendance.js';
import type { MonitoringActor } from '../../../libs/contracts/src/attendance.js';
import { InternalClient } from '../../../libs/common/src/rpc.js';
import { ATTENDANCE_CLIENT, attendanceError } from './attendance-api.js';
import { AttendanceMediaClient } from './attendance-media.client.js';
import { failure, RequireRoles, SessionGuard } from './auth-api.js';
import type { AuthRequest } from './auth-api.js';

@ApiTags('Attendance monitoring')
@ApiBearerAuth()
@ApiResponse({ status: 401, description: 'A valid session is required' })
@Controller('attendances')
@UseGuards(SessionGuard)
export class MonitoringApiController {
  constructor(@Inject(ATTENDANCE_CLIENT) private readonly attendance: InternalClient,
    @Inject(AttendanceMediaClient) private readonly media: AttendanceMediaClient) {}

  @Get()
  @RequireRoles('HR_ADMIN')
  @ApiOperation({ summary: 'List submitted attendance (HR)' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'from', required: false, schema: { type: 'string', format: 'date' } })
  @ApiQuery({ name: 'to', required: false, schema: { type: 'string', format: 'date' } })
  @ApiQuery({ name: 'search', required: false, type: String })
  @ApiQuery({ name: 'department', required: false, type: String })
  @ApiQuery({ name: 'status', required: false, enum: ['CHECKED_IN', 'COMPLETED', 'INCOMPLETE'] })
  list(@Query() query: unknown, @Req() req: AuthRequest) {
    return this.call(ATTENDANCE.list, req, { query: this.parse(attendanceListQuery, query, req) });
  }

  @Get('rules')
  @RequireRoles('HR_ADMIN')
  rules(@Req() req:AuthRequest){return this.call(ATTENDANCE.rules,req,{});}

  @Put('rules')
  @RequireRoles('HR_ADMIN')
  saveRule(@Body() body:unknown,@Req() req:AuthRequest){return this.call(ATTENDANCE.saveRule,req,{rule:this.parse(attendanceRuleInput,body,req)});}

  @Get('lateness')
  @RequireRoles('HR_ADMIN')
  lateness(@Query() query:unknown,@Req() req:AuthRequest){return this.call(ATTENDANCE.lateness,req,{query:this.parse(attendanceListQuery,query,req)});}

  @Get('me/history')
  @RequireRoles('EMPLOYEE')
  @ApiOperation({ summary: 'List your own attendance history' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'from', required: false, schema: { type: 'string', format: 'date' } })
  @ApiQuery({ name: 'to', required: false, schema: { type: 'string', format: 'date' } })
  history(@Query() query: unknown, @Req() req: AuthRequest) {
    return this.call(ATTENDANCE.history, req, { query: this.parse(attendanceHistoryQuery, query, req) });
  }

  @Get(':id')
  @RequireRoles('HR_ADMIN', 'EMPLOYEE')
  @ApiOperation({ summary: 'Read attendance detail (HR or record owner)' })
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiResponse({ status: 404, description: 'Record not found or inaccessible' })
  detail(@Param('id') id: string, @Req() req: AuthRequest) {
    return this.call(ATTENDANCE.detail, req, this.parse(attendanceRecordId, { attendanceId: id }, req));
  }

  @Get(':id/evidence/:event')
  @RequireRoles('HR_ADMIN', 'EMPLOYEE')
  @ApiOperation({ summary: 'View a private attendance photo (HR or record owner)' })
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiParam({ name: 'event', enum: ['check-in', 'check-out'] })
  @ApiResponse({ status: 200, description: 'JPEG photo', content: { 'image/jpeg': { schema: { type: 'string', format: 'binary' } } } })
  @ApiResponse({ status: 404, description: 'Photo not found or inaccessible' })
  async evidence(@Param() params: { id: string; event: string }, @Req() req: AuthRequest, @Res() res: Response) {
    const { attendanceId, event } = this.parse(attendanceRecordId.extend({ event: evidenceEvent }),
      { attendanceId: params.id, event: params.event }, req);
    const actor = this.actor(req);
    const client = new AbortController();
    const close = () => client.abort();
    res.once('close', close);
    try {
      const upstream = await this.media.evidence(attendanceId, event, actor, req.correlationId, client.signal);
      const length = Number(upstream.headers['content-length']);
      if (upstream.statusCode !== 200 || upstream.headers['content-type'] !== 'image/jpeg' ||
          !Number.isSafeInteger(length) || length < 1 || length > MAX_PHOTO_BYTES) {
        upstream.destroy();
        throw attendanceError({ code: upstream.statusCode === 404 ? 'EVIDENCE_NOT_FOUND' : 'SERVICE_UNAVAILABLE' }, req.correlationId);
      }
      res.set({ 'Content-Type': 'image/jpeg', 'Content-Length': String(length),
        'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
      await pipeline(upstream, res);
    } catch (error) {
      if (res.destroyed || res.headersSent) return;
      res.removeHeader('Content-Length');
      res.removeHeader('Content-Type');
      throw error instanceof HttpException ? error : attendanceError(undefined, req.correlationId);
    } finally {
      res.off('close', close);
    }
  }

  private actor(req: AuthRequest): MonitoringActor {
    const actor = monitoringActor.safeParse({ role: req.user?.role, employeeId: req.user?.employeeId });
    if (!actor.success) throw failure('FORBIDDEN', req.correlationId);
    return actor.data;
  }

  private parse<T>(schema: z.ZodType<T>, input: unknown, req: AuthRequest) {
    const parsed = schema.safeParse(input);
    if (!parsed.success) throw failure('VALIDATION_ERROR', req.correlationId);
    return parsed.data;
  }

  private async call(pattern: string, req: AuthRequest, input: object) {
    const actor = this.actor(req);
    try {
      return await this.attendance.call(pattern, { ...input, actor }, req.correlationId);
    } catch (error) {
      throw attendanceError(error, req.correlationId);
    }
  }
}
