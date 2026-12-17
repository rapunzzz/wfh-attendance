import { loadEnvFile } from 'node:process';
import { z } from 'zod';

export function loadEnvironment() {
  try {
    loadEnvFile(process.env.ENV_FILE ?? '../.env');
  } catch (error) {
    if (process.env.ENV_FILE || (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

export function secret(name: string) {
  const value = process.env[name];
  if (!value || Buffer.byteLength(value) < 32 || value.startsWith('replace-')) {
    throw new Error(`${name} must be a generated secret of at least 32 bytes`);
  }
  return value;
}

export function port(name: string, fallback: number) {
  const value = z.coerce.number().int().min(1).max(65535).safeParse(process.env[name] ?? fallback);
  if (!value.success) throw new Error(`${name} must be a valid port`);
  return value.data;
}
