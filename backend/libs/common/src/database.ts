import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { DataSourceOptions } from 'typeorm';
import { port } from './config.js';

export const databaseOwners = ['AUTH', 'EMPLOYEE', 'ATTENDANCE'] as const;
export type DatabaseOwner = (typeof databaseOwners)[number];

export function databaseCredentials(owner: DatabaseOwner) {
  const name = owner.toLowerCase();
  const password = process.env[`${owner}_DB_PASSWORD`];
  if (!password || !/^[A-Za-z0-9_-]{24,128}$/.test(password) || password.startsWith('replace-')) {
    throw new Error(`${owner}_DB_PASSWORD must be a generated base64url secret (24–128 characters)`);
  }
  const rawUser = process.env[`${owner}_DB_USER`] ?? `${name}_app`;
  const user = z.string().regex(/^[a-z][a-z0-9_]{0,31}$/).safeParse(rawUser);
  if (!user.success || user.data === 'root') throw new Error(`Invalid ${owner}_DB_USER`);
  return { database: `${name}_db`, username: user.data, password };
}

export function dataSourceOptions(owner: DatabaseOwner): DataSourceOptions {
  const { allowPublicKeyRetrieval, ...connection } = databaseConnection();
  return {
    type: 'mysql',
    ...connection,
    extra: { allowPublicKeyRetrieval },
    ...databaseCredentials(owner),
    timezone: 'Z',
    charset: 'utf8mb4',
    connectTimeout: 2000,
    poolSize: 8,
    synchronize: false,
    logging: false,
  };
}

export function databaseConnection() {
  const host = process.env.DB_HOST ?? '127.0.0.1';
  const tlsCA = process.env.DB_TLS_CA;
  const loopback = host === '127.0.0.1' || host === '::1';
  if (!tlsCA && (!loopback || process.env.NODE_ENV === 'production')) {
    throw new Error('DB_TLS_CA is required outside loopback development');
  }
  return {
    host,
    port: port('DB_PORT', 3306),
    ssl: tlsCA ? { ca: readFileSync(tlsCA), rejectUnauthorized: true, verifyIdentity: true } : undefined,
    allowPublicKeyRetrieval: loopback && !tlsCA,
  };
}
