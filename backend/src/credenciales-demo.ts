import type Database from 'better-sqlite3';
import type { Express, Request } from 'express';
import { cuentasDemo } from './demo.js';
import type { CredencialDemo } from './dominio.js';
import { verificarPassword } from './seguridad.js';
import { TENANT_LEGADO_ID } from './tenants.js';

function origenEscritorio(req: Request): boolean {
  const local = ['127.0.0.1', '::ffff:127.0.0.1'];
  const host = '127.0.0.1:' + req.socket.localPort;
  const origin = req.get('Origin');
  const sitio = req.get('Sec-Fetch-Site');
  return local.includes(req.socket.remoteAddress ?? '') && req.get('host') === host
    && !req.get('Forwarded') && !req.get('X-Forwarded-For') && !req.get('X-Forwarded-Host')
    && (!origin || origin === 'http://' + host) && (!sitio || sitio === 'same-origin')
    && req.get('X-SIGEM-Demo') === '1';
}

function hashesDemo(db: Database.Database): Map<string, string> {
  const hashes = new Map<string, string>();
  const demo = db.prepare(`SELECT 1 FROM tenants WHERE id = ? AND estado = 'ACTIVO'
    AND nombre_empresa = 'Manufacturas Andina · Demo' AND NOT EXISTS (SELECT 1 FROM tenants WHERE id <> ?)`)
    .get(TENANT_LEGADO_ID, TENANT_LEGADO_ID);
  if (!demo) return hashes;
  const hash = db.prepare<[number, string, string, string], { password_hash: string }>(`
    SELECT password_hash FROM usuarios WHERE tenant_id = ? AND rut = ? AND rol = ? AND nombre = ? AND activo = 1`);
  for (const { rol, nombre, rut } of cuentasDemo) {
    const cuenta = hash.get(TENANT_LEGADO_ID, rut, rol, nombre);
    if (cuenta) hashes.set(rut, cuenta.password_hash);
  }
  return hashes;
}

export function montarCredencialesDemo(app: Express, conectar: () => Database.Database, escritorio: boolean): void {
  if (!escritorio || process.env.NODE_ENV === 'production') return;
  app.get('/auth/credenciales-demo', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!origenEscritorio(req)) { res.sendStatus(404); return; }
    const hashes = hashesDemo(conectar());
    const cuentas = await Promise.all(cuentasDemo.map(async ({ rol, rut }): Promise<CredencialDemo | undefined> => {
      const password = process.env['DEMO_PASSWORD_' + rol];
      const hash = hashes.get(rut);
      if (!hash || !password || password.length < 16 || !await verificarPassword(password, hash)) return;
      return { rut, rol, password };
    }));
    // Una restauración o desactivación puede haber ocurrido mientras bcrypt verificaba las claves.
    const actuales = hashesDemo(conectar());
    const validas = cuentas.filter((c): c is CredencialDemo => !!c && hashes.get(c.rut) === actuales.get(c.rut));
    if (!validas.length) { res.sendStatus(404); return; }
    res.json(validas);
  });
}
