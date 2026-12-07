import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

if (!process.send || !/^[a-f0-9]{64}$/.test(process.env.SIGEM_CLAVE_VENTANA || '')) {
  throw new Error('Abre SIGEM desde su aplicación de escritorio.');
}
const root = dirname(fileURLToPath(import.meta.url));
const local = resolve(process.env.SIGEM_DIRECTORIO_LOCAL || (process.platform === 'win32'
  ? join(process.env.LOCALAPPDATA || homedir(), 'SIGEM')
  : join(homedir(), 'Library', 'Application Support', 'SIGEM')));
mkdirSync(local, { recursive: true, mode: 0o700 });
const archivo = join(local, 'credenciales-demo.json');
let config;
try {
  config = JSON.parse(readFileSync(archivo, 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  const roles = ['SUPERVISOR', 'TECNICO', 'TRABAJADOR', 'BODEGA', 'JEFATURA'];
  const claves = Object.fromEntries(roles.map(rol => [rol, randomBytes(18).toString('hex')]));
  config = { jwt: randomBytes(32).toString('hex'), claves };
  writeFileSync(archivo, JSON.stringify(config, null, 2), { mode: 0o600, flag: 'wx' });
}
Object.assign(process.env, {
  NODE_ENV: 'development', SIGEM_ESCRITORIO: '1', JWT_SECRET: config.jwt,
  DB_PATH: join(local, 'sigem.sqlite'), UPLOADS_DIR: join(local, 'uploads'), PORT: '0',
});
for (const [rol, clave] of Object.entries(config.claves)) process.env['DEMO_PASSWORD_' + rol] = clave;
process.chdir(join(root, 'app'));
process.argv.push('--web');
await import('./app/backend/dist/server.js');
