import { randomUUID } from 'node:crypto';
import { request } from 'node:https';
import type { IncomingMessage } from 'node:http';
import { Injectable } from '@nestjs/common';
import { port, secret } from '../../../libs/common/src/config.js';
import { clientTls } from '../../../libs/common/src/rpc.js';
import type { AttendanceAction, AttendanceActor, MonitoringActor } from '../../../libs/contracts/src/attendance.js';

@Injectable()
export class AttendanceMediaClient {
  private readonly key = secret('GATEWAY_ATTENDANCE_KEY');
  private readonly tls = clientTls('ATTENDANCE');
  private readonly host = process.env.ATTENDANCE_HOST ?? '127.0.0.1';
  private readonly port = port('ATTENDANCE_HTTP_PORT', 3004);

  evidence(attendanceId: string, event: AttendanceAction, actor: MonitoringActor, correlationId: string, closed: AbortSignal) {
    return new Promise<IncomingMessage>((resolve, reject) => {
      const upstream = request({
        ...this.tls, hostname: this.host, port: this.port, method: 'GET',
        path: `/internal/attendance/${encodeURIComponent(attendanceId)}/evidence/${event}`,
        signal: AbortSignal.any([closed, AbortSignal.timeout(8000)]),
        headers: {
          'x-internal-key': this.key, 'x-actor-role': actor.role, 'x-correlation-id': correlationId,
          ...(actor.employeeId ? { 'x-employee-id': actor.employeeId } : {}),
        },
      }, (response) => {
        response.once('error', reject);
        resolve(response);
      });
      upstream.once('error', reject);
      upstream.end();
    });
  }

  submit(action: AttendanceAction, actor: AttendanceActor, correlationId: string, photo: Buffer) {
    const boundary = randomUUID();
    const prefix = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="photo"; filename="photo"\r\nContent-Type: application/octet-stream\r\n\r\n`);
    const suffix = Buffer.from(`\r\n--${boundary}--\r\n`);
    return new Promise<{ status: number; body: unknown }>((resolve, reject) => {
      const upstream = request({
        ...this.tls, hostname: this.host, port: this.port, method: 'POST', path: `/internal/attendance/${action}`,
        signal: AbortSignal.timeout(8000),
        headers: {
          'content-type': `multipart/form-data; boundary=${boundary}`,
          'content-length': prefix.length + photo.length + suffix.length,
          'x-internal-key': this.key, 'x-employee-id': actor.employeeId, 'x-actor-role': actor.role,
          'x-correlation-id': correlationId,
        },
      }, (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        response.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > 32 * 1024) response.destroy(new Error('Invalid Attendance response size'));
          else chunks.push(chunk);
        });
        response.once('error', reject);
        response.once('end', () => {
          try {
            resolve({ status: response.statusCode ?? 503, body: JSON.parse(Buffer.concat(chunks).toString()) as unknown });
          } catch (error) {
            reject(error);
          }
        });
      });
      upstream.once('error', reject);
      upstream.write(prefix);
      upstream.write(photo);
      upstream.end(suffix);
    });
  }
}
