'use strict';

// ADM-04: Monitoreo de la operación.
const test = require('node:test');
const assert = require('node:assert/strict');
const { setupE3 } = require('./support/e3');
const { ROUTE1 } = require('./helpers');

test('ADM-04: solo el administrador accede al monitoreo', async () => {
  const ctx = await setupE3();
  await ctx.api.get('/api/v1/admin/operations').expect(401);
  const driver = await ctx.login('conductor1.demo@voybus.local');
  await ctx.api.get('/api/v1/admin/operations').set(ctx.auth(driver)).expect(403);
});

test('ADM-04: vehículo en circulación con conductor, turno, línea, ubicación, solicitudes, estado e incidencias', async () => {
  const ctx = await setupE3();
  const token = await ctx.login('conductor1.demo@voybus.local');
  const { shift, tripId } = await ctx.startFirstTrip(token);
  await ctx.sendLocation(token, tripId, ...ROUTE1.nearP001a).expect(201);
  const linkId = await ctx.link(tripId, { guestSessionId: (await ctx.guest()).guestSessionId });
  await ctx.request(tripId, linkId, 4);
  await ctx.addStopRequest(tripId, 4);
  await ctx.api.post(`/api/v1/driver/shifts/${shift.id}/incidents`).set(ctx.auth(token))
    .send({ category: 'route', description: 'Semáforo apagado en Av. Costanera' }).expect(201);

  const ops = (await ctx.admin.get('/admin/operations').expect(200)).body.data;
  assert.equal(ops.summary.activeTrips, 1);
  const item = ops.vehicles[0];
  assert.equal(item.tripId, tripId);
  assert.equal(item.vehicle.code, 'VB-001');
  assert.equal(item.vehicle.status, 'operational');
  assert.equal(item.driver.fullName, 'Conductor Demo 1');
  assert.equal(item.driver.employeeCode, 'COND-001');
  assert.equal(item.shift.id, shift.id);
  assert.equal(item.shift.status, 'active');
  assert.equal(item.line.code, 'DEMO-01');
  assert.equal(item.route.direction, 'outbound');
  assert.equal(item.location.latitude, ROUTE1.nearP001a[0]);
  assert.equal(item.location.locationStale, false);
  assert.equal(item.pendingStops.length, 1);
  assert.equal(item.pendingStops[0].sequence, 4);
  assert.equal(item.pendingStops[0].requestCount, 2);
  assert.equal(item.incidents[0].description, 'Semáforo apagado en Av. Costanera');
  assert.equal(ops.summary.openIncidents, 1);

  // Filtro por linea.
  const lineId = await ctx.idOf(`SELECT id FROM lines WHERE code = 'DEMO-02'`);
  assert.equal((await ctx.admin.get(`/admin/operations?lineId=${lineId}`).expect(200)).body.data.vehicles.length, 0);
});

test('ADM-04: GPS atrasado conserva la última hora; no marca ausencia ni fin de viaje', async () => {
  const ctx = await setupE3();
  const token = await ctx.login('conductor1.demo@voybus.local');
  const { tripId } = await ctx.startFirstTrip(token);
  const sent = (await ctx.sendLocation(token, tripId, ...ROUTE1.nearP001a).expect(201)).body.data;
  ctx.clock.advance(120);

  const ops = (await ctx.admin.get('/admin/operations').expect(200)).body.data;
  const item = ops.vehicles.find((v) => v.tripId === tripId);
  assert.ok(item, 'el viaje sigue listado como circulando');
  assert.equal(item.location.locationStale, true);
  assert.equal(item.location.latitude, ROUTE1.nearP001a[0]);
  assert.ok(Date.parse(item.location.locationUpdatedAt) <= Date.parse(sent.receivedAt));
  assert.equal(item.shift.status, 'active');
  assert.equal(ops.summary.staleLocations, 1);
  assert.equal((await ctx.db.get('SELECT status FROM trips WHERE id = ?', [tripId])).status, 'active');
});

test('ADM-04: viaje sin lecturas aparece sin posición; los viajes finalizados dejan de mostrarse', async () => {
  const ctx = await setupE3();
  const token = await ctx.login('conductor1.demo@voybus.local');
  const { tripId } = await ctx.startFirstTrip(token);
  let ops = (await ctx.admin.get('/admin/operations').expect(200)).body.data;
  const item = ops.vehicles.find((v) => v.tripId === tripId);
  assert.equal(item.location.latitude, null);
  assert.equal(item.location.locationStale, true);
  // La consulta publica (RED-03) no muestra buses sin posicion; misma fuente de datos.
  assert.equal((await ctx.api.get('/api/v1/vehicles/active').expect(200)).body.data.length, 0);

  await ctx.api.post(`/api/v1/driver/trips/${tripId}/finish`).set(ctx.auth(token)).expect(200);
  ops = (await ctx.admin.get('/admin/operations').expect(200)).body.data;
  assert.equal(ops.vehicles.length, 0);
});
