import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, renameSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import request from 'supertest';
import Database from 'better-sqlite3';
import { zipSync, unzipSync } from 'fflate';
import { crearAplicacion } from '../dist/app.js';
import { Datos } from '../dist/datos.js';
import { hashPassword } from '../dist/seguridad.js';
import { CambioDeRespaldo, recuperarRestauracion } from '../dist/recuperacion-respaldo.js';

const secret = 'una-clave-interna-para-probar-las-copias-de-sigem';
const password = 'clave de prueba suficientemente larga';
const login = (api, rut) => api.post('/api/auth/login').send({ rut, password }).expect(200).then(r => r.body.token);
const auth = (req, token) => req.set('Authorization', 'Bearer ' + token);
const binary = (res, end) => {
  const chunks = [];
  res.on('data', b => chunks.push(Buffer.from(b))).on('error', end).on('end', () => end(null, Buffer.concat(chunks)));
};
async function fixture(t, escritorio = true) {
  const carpeta = mkdtempSync(join(tmpdir(), 'sigem-respaldos-'));
  const fotos = join(carpeta, 'uploads');
  const datos = new Datos(join(carpeta, 'base.sqlite'));
  const app = await crearAplicacion({ escritorio, secret, datos, uploadsDir: fotos });
  t.after(() => { app.close(); rmSync(carpeta, { recursive: true, force: true }); });
  const passwordHash = await hashPassword(password);
  for (const [rol,rut] of [['JEFATURA','55555555-5'], ['TECNICO','22222222-2']]) {
    datos.crearUsuario({ rut, nombre: rol, rol, activo: true, passwordHash });
  }
  const api = request(app.app);
  const descargar = token => auth(api.get('/api/respaldos/exportar'), token).buffer(true).parse(binary);
  const restaurar = (token, zip) => auth(api.post('/api/respaldos/restaurar'), token).set('Content-Type','application/zip').send(zip);
  return { api, datos, fotos, carpeta, descargar, restaurar };
}

test('Jefatura restaura datos y fotos, revoca sesiones y todos los servicios usan la conexión reabierta', async t => {
  const f = await fixture(t);
  const token = await login(f.api, '55555555-5');
  f.datos.db.pragma('journal_mode=WAL');
  const equipo = await auth(f.api.post('/api/activos'), token).send({ codigo:'EQ-0001', nombre:'Prensa',ubicacion:'Nave',criticidad:'ALTA' }).expect(201);
  const contenido_base64 = 'iVBORw0KGgo=';
  const falla = await auth(f.api.post('/api/fallas'), token).send({ equipo_id:equipo.body.id, descripcion:'Pérdida hidráulica', fotos:[{ tipo:'image/png', nombre:'evidencia.png', contenido_base64 }] }).expect(201);
  const { archivo, id } = f.datos.db.prepare('SELECT archivo,id FROM fotos_falla').get();
  const {body:zip} = await f.descargar(token).expect(200).expect('content-type', /application\/zip/);
  f.datos.db.prepare("UPDATE activos SET nombre='Otra'").run();
  writeFileSync(join(f.fotos,archivo), 'distinto');
  await f.restaurar(token, zip).expect(204);
  await auth(f.api.get('/api/auth/me'), token).expect(401);
  const nuevo = await login(f.api, '55555555-5');
  const listado = await auth(f.api.get('/api/activos'), nuevo).expect(200);
  assert.equal(listado.body.items[0].nombre, 'Prensa');
  const foto = await auth(f.api.get('/api/fallas/' + falla.body.id + '/fotos/' + id), nuevo).buffer(true).parse(binary).expect(200);
  assert.equal(foto.body.toString('base64'), contenido_base64);
});

test('Restaurar rechaza datos inválidos antes del reemplazo. Solo Jefatura y una sola empresa', async t => {
  const f = await fixture(t);
  const token = await login(f.api, '55555555-5');
  const tecnico = await login(f.api, '22222222-2');
  const { body:zip } = await f.descargar(token).expect(200);
  await f.api.get('/api/respaldos/exportar').expect(401);
  await f.descargar(tecnico).expect(403);
  await f.restaurar(tecnico,zip).expect(403);
  await auth(f.api.post('/api/respaldos/restaurar'),token).type('json').send({}).expect(415);
  await f.restaurar(token,Buffer.from('Fichero dañado')).expect(400);
  const contenidos = unzipSync(zip);
  const empaquetar = bag => Buffer.from(zipSync(bag,{level:0}));
  await f.restaurar(token,empaquetar({...contenidos,'../archivo':Buffer.from('intruso')})).expect(400);
  await f.restaurar(token,empaquetar({...contenidos,'sigem.sqlite':Buffer.from('base distinta')})).expect(400);

  const copia = join(f.carpeta,'modificada.sqlite');
  writeFileSync(copia,contenidos['sigem.sqlite']);
  const db = new Database(copia);
  db.exec("CREATE TABLE inesperada(dato)");
  db.close();
  const conBaseModificada = () => {
    contenidos['sigem.sqlite'] = readFileSync(copia);
    const m = JSON.parse(Buffer.from(contenidos['manifiesto.json']).toString());
    m.sha256['sigem.sqlite'] = createHash('sha256').update(contenidos['sigem.sqlite']).digest('hex');
    contenidos['manifiesto.json'] = Buffer.from(JSON.stringify(m));
    return empaquetar(contenidos);
  };
  await f.restaurar(token,conBaseModificada()).expect(400);
  const extra = new Database(copia);
  extra.exec("DROP TABLE inesperada; INSERT INTO tenants (nombre_empresa,plan,fecha_suscripcion) VALUES ('Otra','EMPRESA','2026-01-01')");
  extra.close();
  await f.restaurar(token,conBaseModificada()).expect(409);
  await auth(f.api.get('/api/auth/me'), token).expect(200);
  f.datos.crearTenant('Otra', 'EMPRESA', Date.now());
  await f.descargar(token).expect(409);
  await f.restaurar(token,zip).expect(409);
});

test('La API web no publica los respaldos', async t => {
  const f = await fixture(t, false);
  await f.descargar(await login(f.api, '55555555-5')).expect(404);
});

test('El siguiente inicio recupera juntos la base y las fotos si el sistema cae antes del commit', t => {
  const dir = mkdtempSync(join(tmpdir(),'sigem-reinicio-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const base=join(dir,'datos.db'), fotos=join(dir,'fotos');
  writeFileSync(base,'anterior'); mkdirSync(fotos); writeFileSync(join(fotos,'a'),'original');
  const cambio = new CambioDeRespaldo(base, fotos);
  cambio.preparar();
  writeFileSync(cambio.base.nuevo,'nuevo');
  writeFileSync(join(cambio.fotos.nuevo,'b'),'restaurada');
  writeFileSync(cambio.diario,cambio.clave);
  cambio.base.instalar();
  renameSync(fotos,cambio.fotos.anterior);
  recuperarRestauracion(base,fotos);
  recuperarRestauracion(base,fotos);
  assert.equal(readFileSync(base,'utf8'),'anterior');
  assert.equal(readFileSync(join(fotos,'a'),'utf8'),'original');
  assert.equal(existsSync(cambio.diario),false);
});
