import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

function sincronizarCarpeta(dir: string): void {
  // Windows no admite abrir directorios con fs.open; los archivos sí se vacían en ambos sistemas.
  if (process.platform === 'win32') return;
  const fd = openSync(dir, 'r');
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

export function guardarArchivo(path: string, bytes: Buffer | string): void {
  writeFileSync(path, bytes, { flag: 'wx', mode: 0o600, flush: true });
  sincronizarCarpeta(dirname(path));
}

class Destino {
  readonly carpeta: string;
  readonly anterior: string;
  readonly nuevo: string;

  constructor(readonly activo: string, clave: string) {
    this.carpeta = activo + '.sigem-' + clave;
    this.anterior = join(this.carpeta, 'anterior');
    this.nuevo = join(this.carpeta, 'nuevo');
  }

  instalar(): void {
    renameSync(this.activo, this.anterior);
    sincronizarCarpeta(dirname(this.activo));
    sincronizarCarpeta(this.carpeta);
    renameSync(this.nuevo, this.activo);
    sincronizarCarpeta(dirname(this.activo));
    sincronizarCarpeta(this.carpeta);
  }

  revertir(): void {
    if (!existsSync(this.anterior)) return;
    rmSync(this.activo, { recursive: true, force: true });
    renameSync(this.anterior, this.activo);
    sincronizarCarpeta(dirname(this.activo));
    sincronizarCarpeta(this.carpeta);
  }
}

export class CambioDeRespaldo {
  readonly base: Destino;
  readonly fotos: Destino;
  readonly diario: string;
  readonly terminado: string;

  constructor(base: string, fotos: string, readonly clave: string = randomUUID()) {
    this.base = new Destino(base, clave);
    this.fotos = new Destino(fotos, clave);
    this.diario = base + '.sigem-restaurando';
    this.terminado = this.diario + '.completo';
  }

  preparar(): void {
    mkdirSync(this.base.carpeta, { mode: 0o700 });
    mkdirSync(this.fotos.carpeta, { mode: 0o700 });
    mkdirSync(this.fotos.nuevo, { mode: 0o700 });
  }

  instalar(): void {
    const inicio = join(this.base.carpeta, 'inicio');
    guardarArchivo(inicio, this.clave);
    renameSync(inicio, this.diario);
    sincronizarCarpeta(dirname(this.diario));
    this.base.instalar();
    this.fotos.instalar();
  }

  confirmar(): void {
    renameSync(this.diario, this.terminado);
    sincronizarCarpeta(dirname(this.diario));
  }

  limpiar(): void {
    for (const objeto of [this.base, this.fotos]) {
      rmSync(objeto.carpeta, { recursive: true, force: true });
      sincronizarCarpeta(dirname(objeto.activo));
    }
  }
}

/** Ejecutar antes de abrir SQLite. El mismo procedimiento se puede reintentar tras un segundo apagado. */
export function recuperarRestauracion(base: string, fotos: string): void {
  const diario = base + '.sigem-restaurando';
  const completo = diario + '.completo';
  const marcador = existsSync(completo) ? completo : diario;
  if (!existsSync(marcador)) return;
  const clave = readFileSync(marcador, 'utf8');
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(clave)) throw Error('Diario de restauración inválido.');
  const cambio = new CambioDeRespaldo(base, fotos, clave);
  if (marcador === diario) {
    cambio.base.revertir();
    cambio.fotos.revertir();
  }
  cambio.limpiar();
  rmSync(marcador);
  sincronizarCarpeta(dirname(marcador));
}
