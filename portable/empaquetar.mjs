import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { access, chmod, copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packager } from '@electron/packager';

const portable = dirname(fileURLToPath(import.meta.url));
const proyecto = dirname(portable);
const destino = process.argv[2];
if (!['mac', 'windows'].includes(destino)) throw new Error('Elige mac o windows.');
if (destino === 'mac' && process.platform !== 'darwin') throw new Error('Genera la versión de Mac desde macOS.');
if (Number(process.versions.node.split('.')[0]) !== 24) throw new Error('Usa la versión 24 de Node indicada en package.json.');
const mac = destino === 'mac';
const plataforma = mac ? 'darwin' : 'win32';
const arch = mac ? process.arch : 'x64';
const deps = JSON.parse(await readFile(join(proyecto, 'package-lock.json'), 'utf8'));
const version = JSON.parse(await readFile(join(portable, 'package.json'), 'utf8')).electronVersion;
const salida = join(proyecto, 'salida');
await mkdir(salida, { recursive: true });
const temporal = await mkdtemp(join(tmpdir(), 'sigem-empaquetado-'));
const motor = join(temporal, 'motor');
const interfaz = join(temporal, 'interfaz');
const app = join(motor, 'app');

async function copiar(origen, ruta) {
  await mkdir(dirname(ruta), { recursive: true });
  await cp(origen, ruta, { recursive: true, dereference: true });
}

async function incluirNode() {
  const binario = join(motor, mac ? 'node' : 'node.exe');
  if (plataforma === process.platform && arch === process.arch) {
    await copyFile(process.execPath, binario);
    await chmod(binario, 0o755);
    return;
  }
  const url = 'https://nodejs.org/dist/' + process.version + '/';
  const archivo = 'win-x64/node.exe';
  const [sumas, respuesta] = await Promise.all([fetch(url + 'SHASUMS256.txt'), fetch(url + archivo)]);
  if (!sumas.ok || !respuesta.ok) throw new Error('No se pudo descargar el runtime oficial de Node para Windows.');
  const hash = (await sumas.text()).split('\n').map(linea => linea.trim().split(/\s+/)).find(([, nombre]) => nombre === archivo)?.[0];
  const runtime = Buffer.from(await respuesta.arrayBuffer());
  if (hash !== createHash('sha256').update(runtime).digest('hex')) throw new Error('La suma SHA-256 del runtime Windows es incorrecta.');
  await writeFile(binario, runtime);
}

async function icono() {
  const identidad = join(proyecto, 'frontend/public/identidad');
  const png = await readFile(join(identidad, 'sigem-256.png'));
  if (!mac) {
    // El directorio de un ICO describe un PNG de 256x256 como ancho/alto cero.
    const cabecera = Buffer.alloc(22);
    cabecera.writeUInt16LE(1, 2);
    cabecera.writeUInt16LE(1, 4);
    cabecera.writeUInt16LE(1, 10);
    cabecera.writeUInt16LE(32, 12);
    cabecera.writeUInt32LE(png.length, 14);
    cabecera.writeUInt32LE(22, 18);
    const ruta = join(temporal, 'SIGEM.ico');
    await writeFile(ruta, Buffer.concat([cabecera, png]));
    return ruta;
  }
  const partes = [];
  for (const [tipo, archivo] of [['ic08', png], ['ic09', await readFile(join(identidad, 'sigem-512.png'))]]) {
    const cabecera = Buffer.alloc(8);
    cabecera.write(tipo); cabecera.writeUInt32BE(archivo.length + 8, 4);
    partes.push(cabecera, archivo);
  }
  const cabecera = Buffer.alloc(8);
  cabecera.write('icns'); cabecera.writeUInt32BE(8 + partes.reduce((suma, p) => suma + p.length, 0), 4);
  const ruta = join(temporal, 'SIGEM.icns');
  await writeFile(ruta, Buffer.concat([cabecera, ...partes]));
  return ruta;
}

try {
  await mkdir(interfaz);
  await mkdir(motor);
  await writeFile(join(interfaz, 'package.json'), JSON.stringify({
    name: 'sigem', productName: 'SIGEM', version: deps.version, main: 'ventana.cjs',
    description: 'Sistema de Gestión de Mantenimiento', author: 'Manufacturas Andina S.A.',
  }));
  await copyFile(join(portable, 'ventana.cjs'), join(interfaz, 'ventana.cjs'));
  await copyFile(join(portable, 'iniciar.mjs'), join(motor, 'iniciar.mjs'));
  for (const ruta of ['backend/dist', 'frontend/dist', 'docs/sprint-1/02-contratos-api', 'package.json']) {
    await copiar(join(proyecto, ruta), join(app, ruta));
  }
  for (const [ruta, modulo] of Object.entries(deps.packages)) {
    if (!ruta || modulo.dev || modulo.optional) continue;
    await copiar(join(proyecto, ruta), join(app, ruta));
  }
  await incluirNode();
  const [carpeta] = await packager({
    name: 'SIGEM', dir: interfaz, out: salida, overwrite: true, electronVersion: version,
    platform: plataforma, arch, appBundleId: 'cl.andina.sigem.local', appVersion: deps.version,
    icon: await icono(), asar: true, prune: false, extraResource: motor, osxSign: false,
    ...(process.env.ELECTRON_CACHE ? { download: { cacheRoot: process.env.ELECTRON_CACHE } } : {}),
  });
  const bundle = mac ? join(carpeta, 'SIGEM.app') : carpeta;
  const motorFinal = mac ? join(bundle, 'Contents/Resources/motor') : join(bundle, 'resources/motor');
  if (mac) execFileSync('codesign', ['--force', '--deep', '--sign', '-', bundle], { stdio: 'inherit' });
  if (plataforma === process.platform && arch === process.arch) {
    execFileSync(process.execPath, [join(portable, 'probar.mjs'), motorFinal], { stdio: 'inherit', timeout: 90_000 });
  } else {
    for (const ruta of ['node.exe', 'app/node_modules/better-sqlite3/prebuilds/win32-x64.node', 'app/node_modules/bcrypt/prebuilds/win32-x64/bcrypt.node']) {
      await access(join(motorFinal, ruta));
    }
    console.log('Paquete cruzado Windows. La ejecución nativa se prueba en el job de Windows.');
  }
  const zip = join(salida, 'SIGEM-' + destino + '-' + arch + '.zip');
  await rm(zip, { force: true });
  if (mac) execFileSync('ditto', ['-c', '-k', '--keepParent', bundle, zip], { stdio: 'inherit' });
  else if (process.platform === 'win32') {
    execFileSync('tar.exe', ['-a', '-cf', zip, '-C', dirname(carpeta), basename(carpeta)], { stdio: 'inherit' });
  } else {
    execFileSync('zip', ['-q', '-r', zip, basename(carpeta)], { cwd: dirname(carpeta), stdio: 'inherit' });
  }
  console.log(zip);
} finally {
  await rm(temporal, { recursive: true, force: true });
}
