import assert from 'node:assert/strict';
import { test } from 'node:test';
import request from 'supertest';
import { crearAplicacion } from '../dist/app.js';
import { sembrarDemo } from '../dist/demo.js';

const rutPorRol = {
  JEFATURA: '55555555-5', SUPERVISOR: '11111111-1', TECNICO: '22222222-2',
  TRABAJADOR: '33333333-3', BODEGA: '44444444-4',
};
const ruta = '/api/auth/credenciales-demo';
const secret = 'jwt-solo-para-pruebas-de-la-demo-local';

test('El escritorio ofrece cinco credenciales válidas exclusivamente para la empresa demo', async t => {
  const claves = Object.fromEntries(Object.keys(rutPorRol).map(rol => ['DEMO_PASSWORD_' + rol, 'Clave-de-prueba-para-' + rol]));
  for (const [variable, valor] of Object.entries(claves)) {
    const anterior = process.env[variable];
    process.env[variable] = valor;
    t.after(() => {
      if (anterior === undefined) delete process.env[variable];
      else process.env[variable] = anterior;
    });
  }
  const backend = await crearAplicacion({ secret, escritorio: true });
  t.after(() => backend.close());
  const api = request(backend.app);
  const consultar = () => api.get(ruta).set('X-SIGEM-Demo', '1');
  await consultar().expect(404);
  await sembrarDemo(backend.datos.db);
  await api.get(ruta).expect(404);
  await consultar().set('Host', 'ajeno.example').expect(404);
  await consultar().set('Origin', 'https://ajeno.example').expect(404);
  await consultar().set('Sec-Fetch-Site', 'cross-site').expect(404);
  await consultar().set('X-Forwarded-For', '192.0.2.1').expect(404);
  const { body } = await consultar().expect('Cache-Control', 'no-store').expect(200);
  assert.deepEqual(body.map(c => c.rol).sort(), Object.keys(rutPorRol).sort());
  for (const { rut, rol, password } of body) {
    assert.equal(rut, rutPorRol[rol]);
    const login = await api.post('/api/auth/login').send({ rut, password }).expect(200);
    assert.equal(login.body.usuario.rol, rol);
  }
  backend.datos.db.prepare("UPDATE usuarios SET activo=0 WHERE rol='JEFATURA'").run();
  const restantes = await consultar().expect(200);
  assert.equal(restantes.body.some(c => c.rol === 'JEFATURA'), false);
  backend.datos.db.prepare("INSERT INTO tenants(nombre_empresa,plan,fecha_suscripcion,estado) VALUES('Otra empresa','PARTICULAR','2026-01-01','ACTIVO')").run();
  await consultar().expect(404);
});

test('El servidor web no publica credenciales demo', async t => {
  const backend = await crearAplicacion({ secret });
  t.after(() => backend.close());
  await request(backend.app).get(ruta).set('X-SIGEM-Demo', '1').expect(404);
});
