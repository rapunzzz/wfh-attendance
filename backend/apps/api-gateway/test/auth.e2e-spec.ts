import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { createServer as createTlsServer } from 'node:tls';
import { readFileSync } from 'node:fs';
import { randomUUID, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { decodeJwt, SignJWT } from 'jose';
import { DataSource } from 'typeorm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dataSourceOptions, databaseOwners } from '../../../libs/common/src/database.js';
import { loadEnvironment, secret } from '../../../libs/common/src/config.js';
import { InternalClient } from '../../../libs/common/src/rpc.js';
import type { LoginResult } from '../../../libs/contracts/src/auth.js';
import { AUTH } from '../../../libs/contracts/src/auth.js';

async function freePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected an IP socket');
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return address.port;
}

describe.skipIf(process.env.RUN_AUTH_INTEGRATION !== '1')('M02 Auth (HTTP, TLS/TCP and MySQL)', () => {
  const processes: ChildProcess[] = [];
  let env: NodeJS.ProcessEnv;
  let api: ReturnType<typeof request>;
  let authDb: DataSource;
  let employeeDb: DataSource;
  let employee: ChildProcess;
  let auth: ChildProcess;
  let alice: LoginResult;

  async function start(name: string) {
    const child = spawn(process.execPath, [`dist/apps/${name}/main.js`], { env });
    processes.push(child);
    let output = '';
    const track = (chunk: Buffer) => { output = (output + chunk.toString()).slice(-10_000); };
    child.stdout.on('data', track);
    child.stderr.on('data', track);
    const log = name === 'api-gateway' ? 'Nest application successfully started' : 'Nest microservice successfully started';
    for (let i = 0; i < 120; i++) {
      if (child.exitCode !== null || child.signalCode !== null) throw new Error(`${name} failed to start: ${output}`);
      if (output.includes(log)) {
        await delay(100);
        return child;
      }
      await delay(50);
    }
    throw new Error(`${name} startup timed out: ${output}`);
  }

  async function stop(child: ChildProcess) {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, 'exit');
    child.kill();
    await exited;
  }

  beforeAll(async () => {
    loadEnvironment();
    if (!process.env.DEMO_PASSWORD) throw new Error('Run against seeded, disposable local MySQL only');
    const [gatewayPort, authPort, employeePort] = await Promise.all([freePort(), freePort(), freePort()]);
    env = { ...process.env, AUTH_HOST: '127.0.0.1', EMPLOYEE_HOST: '127.0.0.1',
      GATEWAY_BIND_HOST: '127.0.0.1', SERVICE_BIND_HOST: '127.0.0.1',
      PORT: `${gatewayPort}`, AUTH_PORT: `${authPort}`, EMPLOYEE_PORT: `${employeePort}` };
    authDb = await new DataSource(dataSourceOptions('AUTH')).initialize();
    employeeDb = await new DataSource(dataSourceOptions('EMPLOYEE')).initialize();
    [employee, auth] = await Promise.all([start('employee-service'), start('auth-service'), start('api-gateway')]);
    api = request(`http://127.0.0.1:${gatewayPort}`);
  }, 20_000);

  afterAll(async () => {
    await Promise.all(processes.map(stop));
    if (authDb?.isInitialized) await authDb.destroy();
    if (employeeDb?.isInitialized) await employeeDb.destroy();
  });

  const login = (email: string, password = process.env.DEMO_PASSWORD) => api.post('/api/auth/login').send({ email, password });
  const bearer = (token: string) => `Bearer ${token}`;
  const me = (token: string) => api.get('/api/auth/me').set('Authorization', bearer(token));

  it('signs in both roles and keeps a session after an Auth restart', async () => {
    const hr = await login(' HR@EXAMPLE.TEST ').expect(200).expect('Cache-Control', 'no-store');
    expect(hr.body.user).toMatchObject({ email: 'hr@example.test', role: 'HR_ADMIN', employeeId: null });
    const response = await login('employee1@example.test').expect(200);
    alice = response.body as LoginResult;
    expect(alice.user.role).toBe('EMPLOYEE');
    expect(alice.user).not.toHaveProperty('password_hash');
    const bob = await login('employee2@example.test').expect(200);
    expect(bob.body.user.employeeId).not.toBe(alice.user.employeeId);
    await stop(auth);
    await me(alice.accessToken).expect(503);
    auth = await start('auth-service');
    await me(alice.accessToken).expect(200, alice.user);
    const [audit] = await authDb.query<{ correlation_id: string; action: string }[]>(
      'SELECT correlation_id, action FROM auth_audit WHERE correlation_id = ?', [response.headers['x-correlation-id']],
    );
    expect(audit).toMatchObject({ correlation_id: response.headers['x-correlation-id'], action: 'LOGIN' });
  }, 20_000);

  it('rejects malformed requests and missing, forged, expired or wrongly scoped credentials', async () => {
    await api.post('/api/auth/login').send({ ...alice.user, password: 'irrelevant' }).expect(400);
    const bad = await login('hr@example.test', 'incorrect').expect(401);
    const unknown = await login('unknown@example.test', 'incorrect').expect(401);
    expect(unknown.body.code).toBe(bad.body.code);
    expect(unknown.body.message).toBe(bad.body.message);
    await api.get('/api/auth/me').expect(401);
    await api.post('/api/auth/logout').expect(401);
    const claims = decodeJwt(alice.accessToken);
    const signed = (key: Uint8Array, expiry: number, audience = 'wfh-api') => new SignJWT({ sid: claims.sid })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' }).setSubject(alice.user.id)
      .setIssuer('wfh-auth').setAudience(audience).setExpirationTime(expiry).sign(key);
    const now = Math.floor(Date.now() / 1000);
    const realKey = Buffer.from(secret('JWT_SECRET'));
    await me(await signed(randomBytes(32), now + 60)).expect(401);
    await me(await signed(realKey, now - 60)).expect(401);
    await me(await signed(realKey, now + 60, 'different-api')).expect(401);
    await me(await apiTokenWithoutSession(realKey, alice.user.id, now + 60)).expect(401);
  });

  it('rejects pending, inactive and disabled employees with no stale-session bypass', async () => {
    try {
      for (const status of ['PENDING', 'INACTIVE']) {
        await employeeDb.query('UPDATE employees SET employment_status = ? WHERE id = ?', [status, alice.user.employeeId]);
        await login(alice.user.email).expect(401);
        await me(alice.accessToken).expect(403);
      }
    } finally {
      await employeeDb.query("UPDATE employees SET employment_status = 'ACTIVE' WHERE id = ?", [alice.user.employeeId]);
    }
    try {
      await authDb.query('UPDATE users SET is_active = FALSE WHERE id = ?', [alice.user.id]);
      await login(alice.user.email).expect(401);
      await me(alice.accessToken).expect(401);
    } finally {
      await authDb.query('UPDATE users SET is_active = TRUE WHERE id = ?', [alice.user.id]);
    }
  });

  it('fails closed when Employee does not answer within the RPC deadline', async () => {
    await stop(employee);
    const stall = createTlsServer({
      cert: readFileSync(process.env.EMPLOYEE_TLS_CERT ?? '../.local/tls/employee.crt'),
      key: readFileSync(process.env.EMPLOYEE_TLS_KEY ?? '../.local/tls/employee.key'),
    }, (socket) => { sockets.add(socket); });
    const sockets = new Set<import('node:tls').TLSSocket>();
    stall.listen(Number(env.EMPLOYEE_PORT), '127.0.0.1');
    await once(stall, 'listening');
    try {
      const startTime = performance.now();
      await me(alice.accessToken).expect(503);
      expect(performance.now() - startTime).toBeGreaterThan(1000);
      expect(performance.now() - startTime).toBeLessThan(4000);
    } finally {
      for (const socket of sockets) socket.destroy();
      const closed = once(stall, 'close');
      stall.close();
      await closed;
    }
    employee = await start('employee-service');
    await me(alice.accessToken).expect(200);
  }, 12_000);

  it('revokes the session on logout and throttles repeated login attempts', async () => {
    await api.post('/api/auth/logout').set('Authorization', bearer(alice.accessToken)).expect(204, '');
    await me(alice.accessToken).expect(401);
    await stop(auth);
    auth = await start('auth-service');
    await me(alice.accessToken).expect(401);
    await login('hr@example.test', 'incorrect').expect(401);
    await login('hr@example.test', 'incorrect').expect(429);
  }, 12_000);

  it('rejects an internal caller with the wrong link credential and isolates all three databases', async () => {
    const previousPort = process.env.AUTH_PORT;
    process.env.AUTH_PORT = env.AUTH_PORT;
    process.env.M02_WRONG_KEY = randomBytes(32).toString('base64url');
    const wrongLink = new InternalClient('AUTH', 'M02_WRONG_KEY', 1500);
    try {
      await expect(wrongLink.call(AUTH.validate, { token: alice.accessToken }, randomUUID()))
        .rejects.toMatchObject({ code: 'FORBIDDEN' });
    } finally {
      await wrongLink.onApplicationShutdown();
      delete process.env.M02_WRONG_KEY;
      if (previousPort === undefined) delete process.env.AUTH_PORT;
      else process.env.AUTH_PORT = previousPort;
    }

    for (const owner of databaseOwners) {
      const db = await new DataSource(dataSourceOptions(owner)).initialize();
      try {
        const visible = (await db.query<{ Database: string }[]>('SHOW DATABASES')).map((row) => row.Database);
        const mine = `${owner.toLowerCase()}_db`;
        expect(visible).toContain(mine);
        for (const other of databaseOwners.filter((name) => name !== owner)) {
          const name = `${other.toLowerCase()}_db`;
          expect(visible).not.toContain(name);
          await expect(db.query(`USE \`${name}\``)).rejects.toMatchObject({ driverError: { code: 'ER_DBACCESS_DENIED_ERROR' } });
        }
      } finally {
        await db.destroy();
      }
    }
  });
});

function apiTokenWithoutSession(key: Uint8Array, userId: string, exp: number) {
  return new SignJWT({ sid: randomUUID() }).setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(userId).setIssuer('wfh-auth').setAudience('wfh-api').setExpirationTime(exp).sign(key);
}
