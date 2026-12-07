import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = process.argv[2];
const local = await mkdtemp(join(tmpdir(), 'sigem-prueba-'));
const clave = randomBytes(32).toString('hex');
const proceso = fork(join(root, 'iniciar.mjs'), [], {
  cwd: root, execPath: join(root, process.platform === 'win32' ? 'node.exe' : 'node'),
  execArgv: [], env: { ...process.env, SIGEM_DIRECTORIO_LOCAL: local, SIGEM_CLAVE_VENTANA: clave },
  stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
});
const fin = once(proceso, 'exit');
const limite = setTimeout(() => proceso.kill('SIGKILL'), 45_000);
try {
  const [aviso] = await Promise.race([once(proceso, 'message'), fin.then(() => { throw new Error('El servidor salió antes de estar listo.'); })]);
  const url = 'http://127.0.0.1:' + aviso.puerto;
  assert.equal((await fetch(url + '/login')).status, 403);
  const headers = { 'X-Sigem-Ventana': clave };
  const respuesta = await fetch(url + '/login', { headers });
  assert.equal(respuesta.status, 200);
  assert.match(await respuesta.text(), /<html/i);
  const { claves } = JSON.parse(await readFile(join(local, 'credenciales-demo.json'), 'utf8'));
  const login = await fetch(url + '/api/auth/login', {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ rut: '11111111-1', password: claves.SUPERVISOR }),
  });
  assert.equal(login.status, 200);
  const { token } = await login.json();
  const catalogo = await fetch(url + '/api/activos', { headers: { ...headers, Authorization: 'Bearer ' + token } });
  assert.equal((await catalogo.json()).total, 2);
  proceso.disconnect();
  assert.deepEqual(await fin, [0, null]);
  await assert.rejects(fetch(url + '/login', { headers }));
  console.log('Paquete verificado: acceso exclusivo de ventana, login, catálogo, cierre de Node y puerto liberado.');
} finally {
  clearTimeout(limite);
  if (proceso.connected) proceso.disconnect();
  if (proceso.exitCode === null && !proceso.signalCode) proceso.kill('SIGKILL');
  await fin;
  await rm(local, { recursive: true, force: true });
}
