'use strict';

// ADM-01: Gestión de líneas, recorridos y paraderos.
const test = require('node:test');
const assert = require('node:assert/strict');
const { setupE3 } = require('./support/e3');
// Consultas publicas RED-01/RED-02 de Gianny (solo lectura) para comprobar compatibilidad.
const catalog = require('../../src/services/transport');

const STOP_A = { code: 'p-100', name: 'Paradero Admin A', latitude: -23.651, longitude: -70.398 };
const STOP_B = { code: 'P-101', name: 'Paradero Admin B', latitude: -23.655, longitude: -70.399 };
const STOP_C = { code: 'P-102', name: 'Paradero Admin C', latitude: -23.659, longitude: -70.401 };

async function createNetwork(ctx) {
  const line = (await ctx.admin.post('/admin/lines', { code: 'adm-9', name: 'Línea Administrada', colorHex: '#123abc' }).expect(201)).body.data;
  const a = (await ctx.admin.post('/admin/stops', STOP_A).expect(201)).body.data;
  const b = (await ctx.admin.post('/admin/stops', STOP_B).expect(201)).body.data;
  const c = (await ctx.admin.post('/admin/stops', STOP_C).expect(201)).body.data;
  const route = (await ctx.admin.post('/admin/routes', {
    lineId: line.id, direction: 'outbound', serviceDays: [5, 1, 2, 3, 4], startTimeLocal: '06:30', endTimeLocal: '22:00',
    stopIds: [a.id, b.id, c.id],
  }).expect(201)).body.data;
  return { line, a, b, c, route };
}

test('ADM-01: solo el administrador edita la red', async () => {
  const ctx = await setupE3();
  await ctx.api.post('/api/v1/admin/lines').send({ code: 'X1', name: 'Sin sesión', colorHex: '#000000' }).expect(401);
  const driver = await ctx.login('conductor1.demo@voybus.local');
  await ctx.api.post('/api/v1/admin/stops').set(ctx.auth(driver)).send(STOP_A).expect(403);
});

test('ADM-01: crea línea, paraderos y recorrido ordenado; las consultas públicas lo ven de inmediato', async () => {
  const ctx = await setupE3();
  const { line, a, b, c, route } = await createNetwork(ctx);
  assert.equal(line.code, 'ADM-9');
  assert.equal(line.colorHex, '#123ABC');
  assert.equal(a.code, 'P-100');
  assert.deepEqual(route.serviceDays, [1, 2, 3, 4, 5]);
  assert.equal(route.startLabel, 'Paradero Admin A');
  assert.equal(route.endLabel, 'Paradero Admin C');
  assert.deepEqual(route.stops.map((s) => s.code), ['P-100', 'P-101', 'P-102']);
  assert.equal(route.geometry.length, 3, 'sin geometría explícita se usa el trazado de los paraderos');

  const conn = ctx.db.connection;
  const publicLines = catalog.lines(conn, { search: 'ADM-9' }).data;
  assert.equal(publicLines.length, 1);
  assert.equal(publicLines[0].startLabel, 'Paradero Admin A');
  const publicRoute = catalog.route(conn, route.id);
  assert.deepEqual(publicRoute.stops.map((s) => s.code), ['P-100', 'P-101', 'P-102']);
  assert.equal(catalog.stop(conn, b.id).routes[0].lineCode, 'ADM-9');

  // Reordenar de forma atomica.
  const reordered = (await ctx.admin.put(`/admin/routes/${route.id}/stops`, { stopIds: [c.id, a.id, b.id] }).expect(200)).body.data;
  assert.deepEqual(reordered.stops.map((s) => s.sequence), [1, 2, 3]);
  assert.equal(reordered.startLabel, 'Paradero Admin C');
  assert.deepEqual(catalog.route(conn, route.id).stops.map((s) => s.code), ['P-102', 'P-100', 'P-101']);
});

test('ADM-01: códigos únicos, validación geográfica, horarios y paraderos repetidos', async () => {
  const ctx = await setupE3();
  const { line, a } = await createNetwork(ctx);
  let res = await ctx.admin.post('/admin/lines', { code: 'ADM-9', name: 'Duplicada', colorHex: '#000000' });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'LINE_CODE_TAKEN');
  res = await ctx.admin.post('/admin/stops', { ...STOP_A, name: 'Duplicado' });
  assert.equal(res.body.error.code, 'STOP_CODE_TAKEN');
  res = await ctx.admin.post('/admin/stops', { code: 'P-200', name: 'Isla nula', latitude: 0, longitude: 0 });
  assert.equal(res.status, 400);
  assert.ok(res.body.error.details.location);
  res = await ctx.admin.post('/admin/stops', { code: 'P-201', name: 'Sin longitud', latitude: -23.6 });
  assert.equal(res.status, 400);
  res = await ctx.admin.post('/admin/lines', { code: 'L 1', name: 'X', colorHex: 'rojo' });
  assert.ok(res.body.error.details.code && res.body.error.details.colorHex && res.body.error.details.name);
  res = await ctx.admin.post('/admin/routes', {
    lineId: line.id, direction: 'inbound', serviceDays: [1, 1], startTimeLocal: '25:00', endTimeLocal: '22:00', stopIds: [a.id, a.id],
  });
  assert.equal(res.status, 400);
  assert.ok(res.body.error.details.serviceDays && res.body.error.details.startTimeLocal && res.body.error.details.stopIds);
});

test('ADM-01: lo desactivado no se usa en nuevas asignaciones; sin DELETE destructivo', async () => {
  const ctx = await setupE3();
  const { line, a, b, c, route } = await createNetwork(ctx);

  // Paradero usado en un recorrido habilitado no se desactiva.
  let res = await ctx.admin.patch(`/admin/stops/${a.id}`, { active: false });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'STOP_IN_USE');
  // Se quita del recorrido y luego se desactiva; ya no puede volver a asignarse.
  await ctx.admin.put(`/admin/routes/${route.id}/stops`, { stopIds: [b.id, c.id] }).expect(200);
  await ctx.admin.patch(`/admin/stops/${a.id}`, { active: false }).expect(200);
  res = await ctx.admin.put(`/admin/routes/${route.id}/stops`, { stopIds: [a.id, b.id, c.id] });
  assert.equal(res.status, 422);
  assert.equal(res.body.error.code, 'STOP_INACTIVE');
  assert.equal((await ctx.db.get('SELECT COUNT(*) AS n FROM stops WHERE id = ?', [a.id])).n, 1);

  // Recorrido deshabilitado: ADM-03 no lo acepta en turnos nuevos.
  await ctx.admin.patch(`/admin/routes/${route.id}`, { enabled: false }).expect(200);
  const vehicleId = await ctx.idOf(`SELECT id FROM vehicles WHERE code = 'VB-006'`);
  const driverId = await ctx.idOf(`SELECT id FROM users WHERE email = 'conductor2.demo@voybus.local'`);
  const shiftBody = (routeId) => ({
    driverUserId: driverId, vehicleId, plannedStartAt: '2026-11-17T12:00:00.000Z', plannedEndAt: '2026-11-17T16:00:00.000Z',
    plannedTrips: [{ routeId, sequence: 1, plannedStartAt: '2026-11-17T12:10:00.000Z', plannedEndAt: '2026-11-17T13:30:00.000Z' }],
  });
  res = await ctx.admin.post('/admin/shifts', shiftBody(route.id));
  assert.equal(res.status, 422);
  assert.equal(res.body.error.details.reason, 'route_unavailable');

  // Linea suspendida: tampoco.
  await ctx.admin.patch(`/admin/routes/${route.id}`, { enabled: true }).expect(200);
  await ctx.admin.patch(`/admin/lines/${line.id}`, { status: 'suspended' }).expect(200);
  res = await ctx.admin.post('/admin/shifts', shiftBody(route.id));
  assert.equal(res.body.error.details.reason, 'route_unavailable');
  // Una linea deshabilitada desaparece de la consulta publica, pero no se borra.
  await ctx.admin.patch(`/admin/lines/${line.id}`, { status: 'disabled' }).expect(200);
  assert.equal(catalog.lines(ctx.db.connection, { search: 'ADM-9' }).data.length, 0);
  assert.equal((await ctx.admin.get(`/admin/lines/${line.id}`).expect(200)).body.data.status, 'disabled');
});

test('ADM-01: modificar un recorrido no altera el viaje en curso (paraderos y geometría fijados)', async () => {
  const ctx = await setupE3();
  const token = await ctx.login('conductor1.demo@voybus.local');
  const { tripId } = await ctx.startFirstTrip(token);
  const trip = await ctx.db.get(
    'SELECT st.route_id FROM trips t JOIN shift_trips st ON st.id = t.shift_trip_id WHERE t.id = ?', [tripId],
  );
  const before = await ctx.db.all('SELECT sequence, stop_id, stop_name_snapshot FROM trip_stops WHERE trip_id = ? ORDER BY sequence', [tripId]);
  const snapshot = await ctx.db.get('SELECT geometry_json FROM trip_route_snapshots WHERE trip_id = ?', [tripId]);
  assert.ok(snapshot, 'la geometría del viaje se fija al iniciar');

  const route = (await ctx.admin.get(`/admin/routes/${trip.route_id}`).expect(200)).body.data;
  assert.equal(route.activeTrips, 1);
  const reversed = route.stops.map((s) => s.id).reverse();
  await ctx.admin.put(`/admin/routes/${trip.route_id}/stops`, { stopIds: reversed }).expect(200);
  const stopId = route.stops[0].id;
  await ctx.admin.patch(`/admin/stops/${stopId}`, { name: 'Nombre cambiado' }).expect(200);

  const after = await ctx.db.all('SELECT sequence, stop_id, stop_name_snapshot FROM trip_stops WHERE trip_id = ? ORDER BY sequence', [tripId]);
  assert.deepEqual(after, before);
  const snapshotAfter = await ctx.db.get('SELECT geometry_json FROM trip_route_snapshots WHERE trip_id = ?', [tripId]);
  assert.equal(snapshotAfter.geometry_json, snapshot.geometry_json);

  // El avance GPS sigue usando el trazado original del viaje.
  const { ROUTE1 } = require('./helpers');
  await ctx.sendLocation(token, tripId, ...ROUTE1.pastP002a);
  const res = await ctx.sendLocation(token, tripId, ...ROUTE1.pastP002b);
  assert.equal(res.status, 201);
  assert.equal(res.body.data.lastPassedSequence, 2);
});

test('ADM-01: la suspensión de una línea avisa una vez a quienes la tienen como favorita', async () => {
  const ctx = await setupE3();
  const passenger = await ctx.login('pasajero.demo@voybus.local');
  const passengerId = await ctx.idOf(`SELECT id FROM users WHERE email = 'pasajero.demo@voybus.local'`);
  const lineId = await ctx.idOf(`SELECT id FROM lines WHERE code = 'DEMO-02'`);
  await ctx.addFavoriteLine(passengerId, lineId);

  await ctx.admin.patch(`/admin/lines/${lineId}`, { status: 'suspended' }).expect(200);
  let inbox = await ctx.inbox('/me', passenger);
  let notices = inbox.data.filter((n) => n.type === 'line_suspended');
  assert.equal(notices.length, 1);
  assert.equal(notices[0].targetType, 'line');
  assert.equal(notices[0].targetId, lineId);
  // Repetir la consulta o un PATCH sin cambio de estado no duplica.
  await ctx.admin.patch(`/admin/lines/${lineId}`, { name: 'Línea Demo 2 renombrada' }).expect(200);
  inbox = await ctx.inbox('/me', passenger);
  assert.equal(inbox.data.filter((n) => n.type === 'line_suspended').length, 1);
  // Una nueva suspension (otro episodio) si genera un aviso nuevo.
  await ctx.admin.patch(`/admin/lines/${lineId}`, { status: 'active' }).expect(200);
  await ctx.admin.patch(`/admin/lines/${lineId}`, { status: 'suspended' }).expect(200);
  inbox = await ctx.inbox('/me', passenger);
  assert.equal(inbox.data.filter((n) => n.type === 'line_suspended').length, 2);
});
