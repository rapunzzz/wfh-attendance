import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = '/config';
const ready = join(root, '.ready');
const folders = ['mysql', 'db-init', 'auth', 'employee', 'attendance', 'gateway'];
const random = () => randomBytes(32).toString('base64url');
// Protect the parent on POSIX hosts while keeping service-specific mounts readable inside containers.
chmodSync(root, 0o700);

if (process.argv[2] === 'demo-password') {
  if (!existsSync(ready)) throw new Error('Run Docker setup first.');
  const password = /^DEMO_PASSWORD=(.+)$/m.exec(readFileSync(join(root, 'db-init', 'app.env'), 'utf8'))?.[1];
  if (!password) throw new Error('Demo password is missing.');
  console.log(password);
} else if (existsSync(ready)) {
  console.log('Docker configuration already exists. Existing passwords and certificates were preserved.');
} else {
  // Keep the CA signing key in a temporary directory; services only receive the files they need.
  const scratch = mkdtempSync(join(tmpdir(), 'wfh-docker-'));
  try {
    for (const folder of folders) mkdirSync(join(root, folder), { recursive: true });
    const openssl = (...args) => execFileSync('openssl', args, { cwd: scratch, stdio: ['ignore', 'ignore', 'pipe'] });
    openssl('req', '-x509', '-newkey', 'rsa:3072', '-nodes', '-days', '365', '-sha256', '-subj', '/CN=WFH Docker CA',
      '-keyout', 'ca.key', '-out', 'ca.crt', '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign');
    for (const folder of ['mysql', 'auth', 'employee', 'attendance']) {
      const hostname = folder === 'mysql' ? 'mysql' : `${folder}-service`;
      openssl('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-subj', `/CN=${hostname}`, '-keyout', 'server.key', '-out', 'server.csr');
      writeFileSync(join(scratch, 'server.ext'), `subjectAltName=DNS:${hostname}\nextendedKeyUsage=serverAuth\n`);
      openssl('x509', '-req', '-in', 'server.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key', '-set_serial', `0x${randomBytes(16).toString('hex')}`,
        '-days', '365', '-sha256', '-extfile', 'server.ext', '-out', 'server.crt');
      for (const file of ['server.key', 'server.crt']) {
        const target = join(root, folder, file);
        copyFileSync(join(scratch, file), target);
        // Bind mounts must be readable by both the Docker Desktop and native Linux service UIDs.
        chmodSync(target, 0o644);
      }
    }
    for (const folder of folders) copyFileSync(join(scratch, 'ca.crt'), join(root, folder, 'ca.crt'));

    const rootPassword = random();
    const db = { DB_HOST: 'mysql', DB_TLS_CA: '/run/wfh/ca.crt' };
    const server = { SERVICE_BIND_HOST: '0.0.0.0', INTERNAL_TLS_CA: '/run/wfh/ca.crt' };
    const auth = { AUTH_DB_PASSWORD: random() }, employee = { EMPLOYEE_DB_PASSWORD: random() };
    const attendance = { ATTENDANCE_DB_PASSWORD: random() };
    const links = Object.fromEntries(['GATEWAY_AUTH_KEY', 'GATEWAY_EMPLOYEE_KEY', 'GATEWAY_ATTENDANCE_KEY', 'AUTH_EMPLOYEE_KEY', 'EMPLOYEE_AUTH_KEY', 'ATTENDANCE_EMPLOYEE_KEY'].map(key => [key, random()]));
    const pick = (...keys) => Object.fromEntries(keys.map(key => [key, links[key]]));
    const putEnv = (folder, values) => writeFileSync(join(root, folder, 'app.env'), Object.entries(values).map(([name, value]) => `${name}=${value}\n`).join(''));
    writeFileSync(join(root, 'mysql', 'root-password'), `${rootPassword}\n`);
    putEnv('db-init', { ...db, ...auth, ...employee, ...attendance, DB_ACCOUNT_HOST: '%', DB_ADMIN_PASSWORD: rootPassword, DEMO_PASSWORD: random() });
    putEnv('auth', { ...db, ...server, ...auth, ...pick('GATEWAY_AUTH_KEY', 'AUTH_EMPLOYEE_KEY', 'EMPLOYEE_AUTH_KEY'), JWT_SECRET: random(), EMPLOYEE_HOST: 'employee-service', AUTH_TLS_CERT: '/run/wfh/server.crt', AUTH_TLS_KEY: '/run/wfh/server.key' });
    putEnv('employee', { ...db, ...server, ...employee, ...pick('AUTH_EMPLOYEE_KEY', 'EMPLOYEE_AUTH_KEY', 'GATEWAY_EMPLOYEE_KEY', 'ATTENDANCE_EMPLOYEE_KEY'), AUTH_HOST: 'auth-service', EMPLOYEE_TLS_CERT: '/run/wfh/server.crt', EMPLOYEE_TLS_KEY: '/run/wfh/server.key' });
    putEnv('attendance', { ...db, ...server, ...attendance, ...pick('GATEWAY_ATTENDANCE_KEY', 'ATTENDANCE_EMPLOYEE_KEY'), EMPLOYEE_HOST: 'employee-service', ATTENDANCE_TLS_CERT: '/run/wfh/server.crt', ATTENDANCE_TLS_KEY: '/run/wfh/server.key', ATTENDANCE_UPLOAD_DIR: '/var/lib/wfh/photos' });
    putEnv('gateway', { ...pick('GATEWAY_AUTH_KEY', 'GATEWAY_EMPLOYEE_KEY', 'GATEWAY_ATTENDANCE_KEY'), GATEWAY_BIND_HOST: '0.0.0.0', INTERNAL_TLS_CA: '/run/wfh/ca.crt', AUTH_HOST: 'auth-service', EMPLOYEE_HOST: 'employee-service', ATTENDANCE_HOST: 'attendance-service' });
    writeFileSync(ready, '1\n', { flag: 'wx' });
    console.log('Docker configuration created in .local/docker.');
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
