import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ClientProxyFactory, RpcException, Transport } from '@nestjs/microservices';
import type { TcpOptions } from '@nestjs/microservices';
import { firstValueFrom, timeout } from 'rxjs';
import { z } from 'zod';
import type { AuthFailure, EmployeeFailure } from '../../contracts/src/auth.js';
import { port, secret } from './config.js';

type Target = 'AUTH' | 'EMPLOYEE';
const defaults = { AUTH: 3001, EMPLOYEE: 3002 };

export function serverOptions(target: Target): TcpOptions {
  return {
    transport: Transport.TCP,
    options: {
      host: process.env.SERVICE_BIND_HOST ?? '127.0.0.1',
      port: port(`${target}_PORT`, defaults[target]),
      tlsOptions: {
        cert: readFileSync(process.env[`${target}_TLS_CERT`] ?? `../.local/tls/${target.toLowerCase()}.crt`),
        key: readFileSync(process.env[`${target}_TLS_KEY`] ?? `../.local/tls/${target.toLowerCase()}.key`),
        minVersion: 'TLSv1.2',
      },
    },
  };
}

export class InternalClient {
  private readonly client;
  private readonly key: string;

  constructor(target: Target, keyName: string, private readonly deadlineMs: number) {
    this.key = secret(keyName);
    this.client = ClientProxyFactory.create({
      transport: Transport.TCP,
      options: {
        host: process.env[`${target}_HOST`] ?? '127.0.0.1',
        port: port(`${target}_PORT`, defaults[target]),
        tlsOptions: {
          ca: readFileSync(process.env.INTERNAL_TLS_CA ?? '../.local/tls/ca.crt'),
          servername: `${target.toLowerCase()}-service`,
          minVersion: 'TLSv1.2',
          rejectUnauthorized: true,
        },
      },
    });
  }

  call<T>(pattern: string, input: unknown, correlationId: string) {
    return firstValueFrom(this.client.send<T>(pattern, { key: this.key, input, correlationId }).pipe(timeout(this.deadlineMs)));
  }

  onApplicationShutdown() {
    return this.client.close();
  }
}

export function rpcFailure(code: AuthFailure | EmployeeFailure) {
  return new RpcException({ code });
}

const envelope = z.object({ key: z.string().max(512), correlationId: z.uuid(), input: z.unknown() });

export function internalRequest<T>(raw: unknown, expectedKey: string, schema: z.ZodType<T>) {
  const parsed = envelope.safeParse(raw);
  if (!parsed.success) throw rpcFailure('FORBIDDEN');
  const key = Buffer.from(parsed.data.key);
  const expected = Buffer.from(expectedKey);
  if (key.length !== expected.length || !timingSafeEqual(key, expected)) throw rpcFailure('FORBIDDEN');
  const input = schema.safeParse(parsed.data.input);
  if (!input.success) throw rpcFailure('VALIDATION_ERROR');
  return { input: input.data, correlationId: parsed.data.correlationId };
}
