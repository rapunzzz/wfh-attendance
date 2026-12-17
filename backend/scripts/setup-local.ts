import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const env = resolve(root, '.env');
const tls = resolve(root, '.local/tls');
const random = () => randomBytes(32).toString('base64url');

function openssl(...args: string[]) {
  execFileSync('openssl', args, {
    cwd: tls, stdio: ['ignore', 'ignore', 'pipe'],
    env: { ...process.env, OPENSSL_CONF: resolve(tls, 'req.cnf') },
  });
}

mkdirSync(tls, { recursive: true, mode: 0o700 });
writeFileSync(resolve(tls, 'req.cnf'), '[req]\ndistinguished_name=dn\n[dn]\n');
if (!existsSync(resolve(tls, 'ca.crt'))) {
  openssl('req', '-x509', '-newkey', 'rsa:3072', '-nodes', '-days', '365', '-sha256',
    '-subj', '/CN=WFH local CA', '-keyout', 'ca.key', '-out', 'ca.crt',
    '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign');
}
for (const service of ['auth', 'employee']) {
  if (existsSync(resolve(tls, `${service}.crt`))) continue;
  writeFileSync(resolve(tls, `${service}.ext`), `subjectAltName=DNS:${service}-service\nextendedKeyUsage=serverAuth\n`);
  openssl('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-subj', `/CN=${service}-service`,
    '-keyout', `${service}.key`, '-out', `${service}.csr`);
  openssl('x509', '-req', '-in', `${service}.csr`, '-CA', 'ca.crt', '-CAkey', 'ca.key',
    '-set_serial', `0x${randomBytes(16).toString('hex')}`, '-days', '365', '-sha256',
    '-extfile', `${service}.ext`, '-out', `${service}.crt`);
}
if (!existsSync(env)) {
  const keys = ['DB_ADMIN_PASSWORD', 'AUTH_DB_PASSWORD', 'EMPLOYEE_DB_PASSWORD', 'ATTENDANCE_DB_PASSWORD',
    'JWT_SECRET', 'GATEWAY_AUTH_KEY', 'AUTH_EMPLOYEE_KEY', 'DEMO_PASSWORD'];
  writeFileSync(env, keys.map((key) => `${key}=${random()}`).join('\n') + '\n', { flag: 'wx', mode: 0o600 });
}
console.log('Local .env and internal TLS certificates are ready. Existing files were preserved.');
