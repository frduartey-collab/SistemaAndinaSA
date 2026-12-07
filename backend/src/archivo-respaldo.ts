import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { zipSync, unzipSync, type Unzipped } from 'fflate';
import Database from 'better-sqlite3';
import { ErrorAPI } from './errores.js';

export const MAX_ZIP = 128 * 1024 * 1024;
const MAX_FOTO = 5 * 1024 * 1024;
const MAX_MANIFIESTO = 2 * 1024 * 1024;
const MAX_ENTRADAS = 16000;
const FOTO = /^uploads\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const BASE = 'sigem.sqlite';
const MANIFIESTO = 'manifiesto.json';

export function invalido(): ErrorAPI {
  return new ErrorAPI(400, 'RESPALDO_INVALIDO', 'El respaldo está incompleto, dañado o pertenece a una versión incompatible de SIGEM.');
}
function demasiadoGrande(): ErrorAPI {
  return new ErrorAPI(413, 'RESPALDO_DEMASIADO_GRANDE', 'El respaldo supera los límites de esta edición (128 MiB).');
}

function sha(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function empresaUnica(db: Database.Database, tenant: number): void {
  const filas = db.prepare<[], { id: number }>('SELECT id FROM tenants LIMIT 2').all();
  if (filas.length !== 1 || filas[0].id !== tenant) {
    throw new ErrorAPI(409, 'RESPALDO_MULTIEMPRESA', 'El respaldo completo requiere una instalación de una sola empresa.');
  }
}

function referencias(db: Database.Database, archivos: Unzipped): void {
  const refs = db.prepare<[], { archivo: string }>('SELECT archivo FROM fotos_falla WHERE archivo IS NOT NULL').iterate();
  for (const { archivo } of refs) if (!Object.hasOwn(archivos, 'uploads/' + archivo)) throw invalido();
}

export function exportarZip(db: Database.Database, carpeta: string, tenant: number): Buffer {
  empresaUnica(db, tenant);
  if (lstatSync(carpeta).isSymbolicLink()) throw invalido();
  const paginas = Number(db.pragma('page_count', { simple: true }));
  const tamano = Number(db.pragma('page_size', { simple: true }));
  if (paginas * tamano > MAX_ZIP) throw demasiadoGrande();
  const archivos: Unzipped = { [BASE]: new Uint8Array(db.serialize()) };
  let total = archivos[BASE].length;
  const nombres = readdirSync(carpeta, {withFileTypes: true});
  if (nombres.length + 2 > MAX_ENTRADAS) throw demasiadoGrande();
  for (const entrada of nombres) {
    const nombre = 'uploads/' + entrada.name;
    if (!entrada.isFile() || !FOTO.test(nombre)) throw invalido();
    const path = join(carpeta, entrada.name);
    const size = lstatSync(path).size;
    total += size;
    if (total > MAX_ZIP || size > MAX_FOTO) throw demasiadoGrande();
    archivos[nombre] = readFileSync(path);
  }
  referencias(db, archivos);
  const hashes = Object.fromEntries(Object.entries(archivos).map(([k, v]) => [k, sha(v)]));
  archivos[MANIFIESTO] = Buffer.from(JSON.stringify({ formato: 'sigem-v1', sha256: hashes }));
  if (archivos[MANIFIESTO].length > MAX_MANIFIESTO || total + archivos[MANIFIESTO].length > MAX_ZIP) throw demasiadoGrande();
  // ZIP almacenado. Los bytes de entrada limitan físicamente los bytes que pueden extraerse.
  const salida = zipSync(archivos, { level: 0 });
  if (salida.byteLength > MAX_ZIP) throw demasiadoGrande();
  return Buffer.from(salida.buffer, salida.byteOffset, salida.byteLength);
}

export function leerZip(zip: Buffer): Unzipped {
  if (zip.length > MAX_ZIP) throw demasiadoGrande();
  // Solo aceptamos ZIP32 como los que produce SIGEM: EOCD final, un disco, sin comentario ni ZIP64.
  if (zip.length < 22) throw invalido();
  const fin = zip.length - 22;
  if (zip.readUInt32LE(fin) !== 0x06054b50 || zip.readUInt32LE(fin+4) !== 0 ||
      zip.readUInt16LE(fin+20) !== 0 || zip.readUInt16LE(fin+8) !== zip.readUInt16LE(fin+10) ||
      zip.readUInt16LE(fin+10) > MAX_ENTRADAS || zip.readUInt32LE(fin+12) + zip.readUInt32LE(fin+16) !== fin ||
      (fin >= 20 && zip.readUInt32LE(fin-20) === 0x07064b50)) throw invalido();
  let total = 0;
  const nombres = new Set<string>();
  try {
    const archivos = unzipSync(zip, { filter({ name, size, originalSize, compression }) {
      if (compression !== 0 || size !== originalSize || nombres.has(name) ||
        !(name === BASE || name === MANIFIESTO || FOTO.test(name))) throw invalido();
      const limite = name === BASE ? MAX_ZIP : name === MANIFIESTO ? MAX_MANIFIESTO : MAX_FOTO;
      total += originalSize;
      if (originalSize > limite || total > MAX_ZIP) throw demasiadoGrande();
      nombres.add(name);
      return true;
    } });
    const m = JSON.parse(Buffer.from(archivos[MANIFIESTO]).toString('utf8'));
    if (!m || m.formato !== 'sigem-v1' || !m.sha256 || typeof m.sha256 !== 'object' ||
        !archivos[BASE] || Object.keys(m.sha256).length + 1 !== nombres.size) throw invalido();
    for (const nombre of nombres) {
      if (nombre !== MANIFIESTO && m.sha256[nombre] !== sha(archivos[nombre])) throw invalido();
    }
    return archivos;
  } catch (e) {
    if (e instanceof ErrorAPI) throw e;
    throw invalido();
  }
}

export function validarCopia(path: string, actual: Database.Database, archivos: Unzipped, tenant: number): void {
  const esquema = 'SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name';
  let copia: Database.Database | undefined;
  try {
    copia = new Database(path, { fileMustExist: true });
    copia.pragma('trusted_schema = OFF');
    if (JSON.stringify(copia.prepare(esquema).all()) !== JSON.stringify(actual.prepare(esquema).all())) throw invalido();
    if (copia.pragma('integrity_check(1)', { simple: true }) !== 'ok' || copia.prepare('PRAGMA foreign_key_check').get()) throw invalido();
    empresaUnica(copia, tenant);
    referencias(copia, archivos);
    if (!copia.prepare("SELECT 1 FROM usuarios u JOIN tenants t ON t.id=u.tenant_id WHERE rol='JEFATURA' AND activo=1 AND t.estado='ACTIVO' LIMIT 1").get()) throw invalido();
    copia.pragma('journal_mode = DELETE');
    copia.exec('DELETE FROM sesiones');
  } catch (e) {
    if (e instanceof ErrorAPI) throw e;
    throw invalido();
  } finally { copia?.close(); }
}
