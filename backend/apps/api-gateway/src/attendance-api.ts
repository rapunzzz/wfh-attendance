import { Catch, Controller, Get, HttpCode, HttpException, Inject, Post, Req, UploadedFile, UseFilters, UseGuards, UseInterceptors } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ATTENDANCE, attendanceFailures, photoUploadOptions } from '../../../libs/contracts/src/attendance.js';
import type { AttendanceAction, AttendanceActor, AttendanceFailure } from '../../../libs/contracts/src/attendance.js';
import { InternalClient } from '../../../libs/common/src/rpc.js';
import { failure, RequireRoles, SessionGuard } from './auth-api.js';
import type { AuthRequest } from './auth-api.js';
import { AttendanceMediaClient } from './attendance-media.client.js';

export const ATTENDANCE_CLIENT = Symbol('ATTENDANCE_CLIENT');
const multipart = { schema: { type: 'object', required: ['photo'], properties: { photo: { type: 'string', format: 'binary', description: 'JPEG or PNG, up to 5 MiB' } } } };

export function attendanceError(error: unknown, correlationId: string) {
  const value = (error as { code?: string } | undefined)?.code;
  const code = value && Object.hasOwn(attendanceFailures, value) ? value as AttendanceFailure : 'SERVICE_UNAVAILABLE';
  const [status, message] = attendanceFailures[code];
  return new HttpException({ code, message, correlationId }, status);
}

@Catch(HttpException)
export class AttendanceHttpFilter implements ExceptionFilter<HttpException> {
  catch(exception: HttpException, host: ArgumentsHost) {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const req = context.getRequest<AuthRequest>();
    const resolved = exception.getStatus() === 413 ? attendanceError({ code: 'PHOTO_TOO_LARGE' }, req.correlationId) : exception;
    response.status(resolved.getStatus()).json(resolved.getResponse());
  }
}

@ApiTags('Attendance')
@ApiBearerAuth()
@ApiResponse({ status: 403, description: 'Active employee required' })
@Controller('attendances')
@UseGuards(SessionGuard)
@UseFilters(AttendanceHttpFilter)
@RequireRoles('EMPLOYEE')
export class AttendanceApiController {
  constructor(@Inject(ATTENDANCE_CLIENT) private readonly attendance: InternalClient,
    @Inject(AttendanceMediaClient) private readonly uploads: AttendanceMediaClient) {}

  @Get('me/today')
  @ApiOperation({ summary: 'Get your attendance state for today (Asia/Jakarta)' })
  async today(@Req() req: AuthRequest) {
    const actor = this.actor(req);
    try {
      return await this.attendance.call(ATTENDANCE.today, actor, req.correlationId);
    } catch (error) {
      throw attendanceError(error, req.correlationId);
    }
  }

  @Post('check-in')
  @UseInterceptors(FileInterceptor('photo', photoUploadOptions))
  @ApiConsumes('multipart/form-data')
  @ApiBody(multipart)
  @ApiOperation({ summary: 'Check in with photo evidence' })
  @ApiResponse({ status: 409, description: 'Already checked in' })
  checkIn(@Req() req: AuthRequest, @UploadedFile() file?: { buffer: Buffer }) {
    return this.submit('check-in', req, file?.buffer);
  }

  @Post('check-out')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('photo', photoUploadOptions))
  @ApiConsumes('multipart/form-data')
  @ApiBody(multipart)
  @ApiOperation({ summary: 'Check out with a different photo' })
  @ApiResponse({ status: 409, description: 'Check-in missing, already checked out, or repeated photo' })
  checkOut(@Req() req: AuthRequest, @UploadedFile() file?: { buffer: Buffer }) {
    return this.submit('check-out', req, file?.buffer);
  }

  private actor(req: AuthRequest): AttendanceActor {
    if (req.user?.role !== 'EMPLOYEE' || !req.user.employeeId) throw failure('FORBIDDEN', req.correlationId);
    return { employeeId: req.user.employeeId, role: 'EMPLOYEE' };
  }

  private async submit(action: AttendanceAction, req: AuthRequest, photo?: Buffer) {
    const actor = this.actor(req);
    if (!photo?.length) throw attendanceError({ code: 'PHOTO_REQUIRED' }, req.correlationId);
    let result: Awaited<ReturnType<AttendanceMediaClient['submit']>>;
    try {
      result = await this.uploads.submit(action, actor, req.correlationId, photo);
    } catch {
      throw attendanceError(undefined, req.correlationId);
    }
    if (result.status !== (action === 'check-in' ? 201 : 200)) throw attendanceError(result.body, req.correlationId);
    return result.body;
  }
}
