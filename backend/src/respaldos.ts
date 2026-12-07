import express, { type Express, type RequestHandler } from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { type Datos } from './datos.js';
import { ErrorAPI } from './errores.js';
import { MAX_ZIP, empresaUnica, exportarZip, leerZip, validarCopia } from './archivo-respaldo.js';
import { CambioDeRespaldo, guardarArchivo, recuperarRestauracion } from './recuperacion-respaldo.js';

function instalar(datos: Datos, fotos: string, bytes: Buffer, tenant: number): void {
  empresaUnica(datos.db, tenant);
  const archivos = leerZip(bytes);
  const cambio = new CambioDeRespaldo(datos.path, fotos);
  let desconectada = false;
  try {
    cambio.preparar();
    guardarArchivo(cambio.base.nuevo, Buffer.from(archivos['sigem.sqlite']));
    for (const [name, foto] of Object.entries(archivos)) {
      if (name.startsWith('uploads/')) guardarArchivo(join(cambio.fotos.nuevo, name.slice(8)), Buffer.from(foto));
    }
    validarCopia(cambio.base.nuevo, datos.db, archivos, tenant);
    // Cerrar cualquier WAL pendiente antes de renombrar archivos (también en Windows).
    const modo = datos.db.pragma('journal_mode = DELETE', { simple: true });
    if (modo !== 'delete') throw new ErrorAPI(409, 'RESPALDO_OCUPADO', 'Cierra otras conexiones y vuelve a intentarlo.');
    datos.close();
    desconectada = true;
    cambio.instalar();
    datos.reabrir();
    cambio.confirmar();
    desconectada = false;
  } finally {
    if (desconectada) datos.close();
    if (existsSync(cambio.diario) || existsSync(cambio.terminado)) recuperarRestauracion(datos.path, fotos);
    else cambio.limpiar();
    if (desconectada) datos.reabrir();
  }
}

export function montarRespaldos(app: Express, datos: Datos, fotos: string, auth: RequestHandler,
  jefatura: RequestHandler): (antes: number) => void {
  let activas = 0;
  let generacion = 0;
  app.use((_req, res, next) => {
    activas++;
    res.locals.generacion = generacion;
    res.once('close', () => { activas--; });
    next();
  });
  app.get('/respaldos/exportar', auth, jefatura, (_req, res) => {
    const zip = exportarZip(datos.db, fotos, datos.tenantId);
    res.attachment('SIGEM-' + new Date().toISOString().slice(0, 10) + '.zip').type('application/zip').send(zip);
  });
  app.post('/respaldos/restaurar', auth, jefatura, (req, res, next) => {
    if (!req.is('application/zip') || req.get('Content-Encoding') && req.get('Content-Encoding') !== 'identity') {
      throw new ErrorAPI(415, 'RESPALDO_INVALIDO', 'Selecciona un archivo de respaldo ZIP de SIGEM.');
    }
    express.raw({ type: 'application/zip', limit: MAX_ZIP, inflate: false })(req, res, (e: unknown) => {
      if (e && typeof e === 'object' && 'type' in e && e.type === 'entity.too.large') {
        return next(new ErrorAPI(413, 'RESPALDO_DEMASIADO_GRANDE', 'El archivo supera 128 MiB.'));
      }
      next(e);
    });
  }, (req, res) => {
    if (activas > 1) throw new ErrorAPI(409, 'RESPALDO_OCUPADO', 'Hay otra operación en curso. Inténtalo de nuevo.');
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new ErrorAPI(400, 'RESPALDO_INVALIDO', 'El respaldo está vacío.');
    // El parser del cuerpo es asíncrono. Revalidar la sesión antes de efectuar el reemplazo.
    const sesion = datos.sesion(res.locals.sesionId);
    if (!sesion || sesion.revocada || res.locals.generacion !== generacion) throw new ErrorAPI(401, 'NO_AUTORIZADO', 'Inicia sesión nuevamente.');
    instalar(datos, fotos, req.body, res.locals.usuario.tenant_id);
    generacion++;
    res.status(204).end();
  });
  return (antes: number) => {
    if (generacion !== antes) throw new ErrorAPI(409, 'RESPALDO_OCUPADO', 'Los datos se restauraron. Repite la operación.');
  };
}
