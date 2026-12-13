'use strict';

/**
 * Entrega 3 — integración con la app REAL (backend/src/app.js de Gianny, sin modificarlo):
 * esquema database/schema.sql, seed de catálogo, autenticación con token opaco y
 * routers de Martín montados por createMartinRouter. Comprueba además la migración
 * idempotente sobre una base ya poblada.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const request = require('supertest');
const { DatabaseSync } = require('node:sqlite');
const { buildApp } = require('../../src/app');
const { seed } = require('../../scripts/seed');
const auth = require('../../src/services/auth');
const travel = require('../../src/services/travel');
const { createNodeSqliteAdapter } = require('../../src/modules/martin-common/nodeSqliteAdapter');
const { applyOperationsUpgrade } = require('../../src/modules/martin-common/operations.upgrade');
const { runMartinSeed } = require('../../src/seeds/martinSeed');
const { FAVORITE_LINES_DDL } = require('./support/favoriteLinesFixture');

const PASSWORD = 'VoyBus2026!';

async function realDb() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(fs.readFileSync(path.join(__dirname, '../../database/schema.sql'), 'utf8'));
  seed(db);
  await runMartinSeed({ db: createNodeSqliteAdapter(db), hashPassword: auth.hashPassword, driverPassword: PASSWORD });
  return db;
}

test('Migración Entrega 3: idempotente sobre una base poblada y sin tocar las 18 tablas', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(fs.readFileSync(path.join(__dirname, '../../database/schema.sql'), 'utf8'));
  seed(db);
  // Datos "de noviembre": conductor con turno y viaje en curso, antes de la migración.
  const before = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name NOT IN ('notifications','driver_profiles','vehicle_status_history','shift_vehicle_conditions','shift_justifications','incidents','trip_route_snapshots','admin_audit_log') ORDER BY name").all();
  const adapter = createNodeSqliteAdapter(db);
  applyOperationsUpgrade(adapter);
  applyOperationsUpgrade(createNodeSqliteAdapter(db)); // segunda ejecución con otro adaptador
  await runMartinSeed({ db: adapter, hashPassword: auth.hashPassword, driverPassword: PASSWORD });
  applyOperationsUpgrade(createNodeSqliteAdapter(db));
  const after = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name NOT IN ('notifications','driver_profiles','vehicle_status_history','shift_vehicle_conditions','shift_justifications','incidents','trip_route_snapshots','admin_audit_log') ORDER BY name").all();
  assert.deepEqual(after, before, 'las tablas del contrato no cambian');
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name);
  for (const t of ['notifications', 'driver_profiles', 'vehicle_status_history', 'incidents', 'admin_audit_log']) {
    assert.ok(tables.includes(t), `falta ${t}`);
  }
  // El conductor del seed de Gianny recibe un identificador; los demo conservan el suyo.
  const profiles = db.prepare('SELECT u.email, p.employee_code FROM driver_profiles p JOIN users u ON u.id = p.user_id').all();
  assert.equal(profiles.find((p) => p.email === 'conductor@voybus.local').employee_code, 'CON-0002');
  assert.equal(profiles.find((p) => p.email === 'conductor1.demo@voybus.local').employee_code, 'COND-001');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM lines').get().n, 5);
  db.close();
});

test('Integración real: auth de Gianny + módulos de Martín (admin, conductor, invitado)', async () => {
  const db = await realDb();
  try {
    db.exec(FAVORITE_LINES_DDL);
    const api = request(buildApp(db));
    const loginAs = async (email) => (await api.post('/api/v1/auth/login').send({ email, password: PASSWORD }).expect(200)).body.data.token;
    const bearer = (token) => ({ Authorization: `Bearer ${token}` });
    const admin = await loginAs('admin@voybus.local');
    const driver = await loginAs('conductor1.demo@voybus.local');

    // ADM-02 con hashPassword real: la cuenta nueva inicia sesión con el login de Gianny.
    await api.post('/api/v1/admin/drivers').set(bearer(admin)).send({
      fullName: 'Conductor Integración', email: 'integracion@voybus.local', employeeCode: 'COND-900', password: 'Integra2026x',
    }).expect(201);
    await api.post('/api/v1/auth/login').send({ email: 'integracion@voybus.local', password: 'Integra2026x' }).expect(200);

    // VEH-03 + VEH-01: turno con estado de recepción, viaje y vínculo real del invitado (VIA-01/02 de Gianny).
    const shift = (await api.get('/api/v1/driver/shifts').set(bearer(driver)).expect(200)).body.data[0];
    await api.post(`/api/v1/driver/shifts/${shift.id}/start`).set(bearer(driver)).send({ condition: 'operational' }).expect(200);
    const trip = (await api.post(`/api/v1/driver/shift-trips/${shift.trips[0].shiftTripId}/start`).set(bearer(driver)).expect(201)).body.data;
    const guest = (await api.post('/api/v1/auth/guest').expect(201)).body.data.token;
    await api.post('/api/v1/trip-links').set(bearer(guest)).send({ vehicleCode: trip.vehicleCode }).expect(201);
    const stops = (await api.get('/api/v1/me/trip-link/stops').set(bearer(guest)).expect(200)).body.data.stops;
    await api.post('/api/v1/me/stop-requests').set(bearer(guest))
      .send({ tripStopId: stops[0].tripStopId, idempotencyKey: crypto.randomUUID() }).expect(201);

    // NTF-01 con la sesión de invitado real (guestSessionId desde req.actor del middleware compartido).
    let inbox = (await api.get('/api/v1/me/notifications').set(bearer(guest)).expect(200)).body;
    assert.equal(inbox.data.filter((n) => n.type === 'stop_next').length, 1);
    await api.post(`/api/v1/me/notifications/${inbox.data[0].id}/read`).set(bearer(guest)).expect(200);

    // ADM-04 y NTF-03 con la API real.
    const ops = (await api.get('/api/v1/admin/operations').set(bearer(admin)).expect(200)).body.data;
    assert.equal(ops.vehicles[0].pendingStops[0].requestCount, 1);
    await api.get('/api/v1/admin/notifications').set(bearer(admin)).expect(200);

    // ADM-01 visible de inmediato en la consulta pública RED-01 de Gianny.
    const line = (await api.post('/api/v1/admin/lines').set(bearer(admin)).send({ code: 'INT-1', name: 'Línea integración', colorHex: '#C62828' }).expect(201)).body.data;
    const publicLine = (await api.get(`/api/v1/lines/${line.id}`).expect(200)).body.data;
    assert.equal(publicLine.code, 'INT-1');

    // Fin de viaje: la solicitud del invitado se cierra (Gianny) y llega el aviso NTF-01.
    await api.post(`/api/v1/driver/trips/${trip.tripId}/finish`).set(bearer(driver)).expect(200);
    assert.equal(travel.currentLink(db, auth.resolveToken(db, guest)), null);
    inbox = (await api.get('/api/v1/me/notifications').set(bearer(guest)).expect(200)).body;
    assert.equal(inbox.data.filter((n) => n.type === 'trip_finished_early').length, 1);

    // Roles: un pasajero no puede administrar; errores con el formato del contrato.
    const passenger = await loginAs('pasajero@voybus.local');
    const forbidden = await api.post('/api/v1/admin/vehicles').set(bearer(passenger)).send({}).expect(403);
    assert.ok(forbidden.body.error.code);
    const invalid = await api.post('/api/v1/admin/vehicles').set(bearer(admin)).send({ code: '' }).expect(400);
    assert.equal(invalid.body.error.code, 'VALIDATION_ERROR');
  } finally {
    db.close();
  }
});
