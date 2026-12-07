import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { recuperarRestauracion } from './recuperacion-respaldo.js';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crearAplicacion } from './app.js';
import { rutaDatos } from './db.js';
import { sembrarDemo } from './demo.js';
import { Datos } from './datos.js';

const produccion = process.env.NODE_ENV === 'production';
const escritorio = !produccion && process.env.SIGEM_ESCRITORIO === '1';
const claveVentana = process.env.SIGEM_CLAVE_VENTANA;
if (escritorio && (!process.send || !claveVentana || !/^[a-f0-9]{64}$/.test(claveVentana))) {
  throw new Error('El modo escritorio requiere su lanzador local.');
}
const webUnificada = produccion || process.argv.includes('--web');
const frontendDir = fileURLToPath(new URL('../../frontend/dist', import.meta.url));
const path = rutaDatos();
const uploadsDir = resolve(process.env.UPLOADS_DIR || fileURLToPath(new URL('../data/uploads', import.meta.url)));
for (const archivoPrivado of [path, uploadsDir]) {
  const ruta = relative(frontendDir, archivoPrivado);
  if (ruta !== '..' && !ruta.startsWith('..' + sep) && !isAbsolute(ruta)) {
    throw new Error('Los datos privados deben quedar fuera del directorio público del frontend.');
  }
}
const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < (escritorio ? 0 : 1) || port > 65535) throw new Error('PORT inválido.');
const host = produccion ? '0.0.0.0' : '127.0.0.1';
const secret = process.env.JWT_SECRET || (produccion ? '' : randomBytes(32).toString('hex'));
if (Buffer.byteLength(secret) < 32) throw new Error('Configura JWT_SECRET con al menos 32 bytes antes de iniciar.');
if (escritorio) recuperarRestauracion(path, uploadsDir);
const backend = await crearAplicacion({
  secret, escritorio,
  datos: new Datos(path),
  frontendDir: webUnificada ? frontendDir : undefined,
  uploadsDir,
  proxyRender: produccion && process.env.RENDER === 'true',
  pagosSimulados: process.env.SIGEM_PAGOS_SIMULADOS === '1',
  pagoWebhookSecret: process.env.SIGEM_WEBHOOK_PAGO_SECRET,
});
await sembrarDemo(backend.datos.db);
const server = createServer((req, res) => {
  if (escritorio && req.headers['x-sigem-ventana'] !== claveVentana) {
    res.writeHead(403, { 'Cache-Control': 'no-store' }).end();
    return;
  }
  backend.app(req, res);
});
server.listen(port, host, () => {
  const direccion = server.address();
  if (!direccion || typeof direccion === 'string') throw new Error('Puerto local no disponible.');
  if (escritorio) process.send?.({ puerto: direccion.port });
  else console.log('Andina API: http://' + host + ':' + direccion.port);
});
function evaluarPreventivos(): void {
  backend.evaluarPreventivosProgramados((tenantId, error) => {
    const mensaje = error instanceof Error ? error.message : String(error);
    console.error('La evaluación preventiva falló para la empresa ' + tenantId + '. ' + mensaje);
  });
}
evaluarPreventivos();
const programadorPreventivos = setInterval(evaluarPreventivos, 60_000).unref();
let cerrando = false;
function close(): void {
  if (cerrando) return;
  cerrando = true;
  clearInterval(programadorPreventivos);
  const limite = setTimeout(() => server.closeAllConnections(), 8_000).unref();
  server.close(() => { clearTimeout(limite); backend.close(); process.exit(0); });
}
process.once('SIGINT', close);
process.once('SIGTERM', close);
if (escritorio) {
  process.once('disconnect', close);
  if (!process.connected) close();
}
