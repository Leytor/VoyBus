'use strict';

// NTF-01, NTF-02 y NTF-03: avisos dentro de la aplicación.
const test = require('node:test');
const assert = require('node:assert/strict');
const { setupE3 } = require('./support/e3');
const { ROUTE1 } = require('./helpers');

const D1 = 'conductor1.demo@voybus.local';
const FIELDS = ['id', 'type', 'title', 'body', 'createdAt', 'readAt', 'targetType', 'targetId'];

test('NTF: permisos por bandeja (401 sin sesión, 403 con otro rol)', async () => {
  const ctx = await setupE3();
  await ctx.api.get('/api/v1/me/notifications').expect(401);
  const driver = await ctx.login(D1);
  await ctx.api.get('/api/v1/me/notifications').set(ctx.auth(driver)).expect(403);
  await ctx.api.get('/api/v1/admin/notifications').set(ctx.auth(driver)).expect(403);
  const passenger = await ctx.login('pasajero.demo@voybus.local');
  await ctx.api.get('/api/v1/driver/notifications').set(ctx.auth(passenger)).expect(403);
  await ctx.api.get('/api/v1/me/notifications?limit=0').set(ctx.auth(passenger)).expect(400);
});

test('NTF-01: invitado recibe "tu paradero es el siguiente" y "viaje finalizó antes", sin duplicados', async () => {
  const ctx = await setupE3();
  const token = await ctx.login(D1);
  const { tripId } = await ctx.startFirstTrip(token);
  const guest = await ctx.guest();
  const linkId = await ctx.link(tripId, { guestSessionId: guest.guestSessionId });
  await ctx.request(tripId, linkId, 2);

  // El avance GPS (supera P001) deja P002 como siguiente: aviso en la transaccion del conductor.
  await ctx.sendLocation(token, tripId, ...ROUTE1.nearP001a).expect(201);
  await ctx.sendLocation(token, tripId, ...ROUTE1.nearP001b).expect(201);
  let inbox = await ctx.inbox('/me', guest.token);
  const next = inbox.data.filter((n) => n.type === 'stop_next');
  assert.equal(next.length, 1);
  assert.deepEqual(Object.keys(next[0]).sort(), FIELDS.slice().sort());
  assert.match(next[0].body, /Av\. Costanera Sur/);
  assert.equal(next[0].targetType, 'trip');
  assert.equal(next[0].targetId, tripId);
  assert.equal(inbox.meta.unreadCount, 1);

  await ctx.api.post(`/api/v1/driver/trips/${tripId}/finish`).set(ctx.auth(token)).expect(200);
  inbox = await ctx.inbox('/me', guest.token);
  inbox = await ctx.inbox('/me', guest.token);
  assert.equal(inbox.data.filter((n) => n.type === 'stop_next').length, 1);
  const finished = inbox.data.filter((n) => n.type === 'trip_finished_early');
  assert.equal(finished.length, 1);
  assert.match(finished[0].body, /antes de llegar/);
  // Orden: mas recientes primero.
  assert.equal(inbox.data[0].type, 'trip_finished_early');
});

test('NTF-01: aviso por estado `next` creado por el flujo del pasajero (reconciliación al consultar)', async () => {
  const ctx = await setupE3();
  const token = await ctx.login(D1);
  const { tripId } = await ctx.startFirstTrip(token);
  const passengerToken = await ctx.login('pasajero.demo@voybus.local');
  const passengerId = await ctx.idOf(`SELECT id FROM users WHERE email = 'pasajero.demo@voybus.local'`);
  const linkId = await ctx.link(tripId, { userId: passengerId });
  const requestId = await ctx.request(tripId, linkId, 1);
  // Simula que VIA-02 (Gianny) guarda la solicitud directamente como `next`.
  await ctx.db.run(`UPDATE stop_requests SET status = 'next' WHERE id = ?`, [requestId]);
  const inbox = await ctx.inbox('/me', passengerToken);
  assert.equal(inbox.data.filter((n) => n.type === 'stop_next').length, 1);
});

test('NTF-01: incidencia del recorrido; invitados no reciben avisos de favoritos; leer es propio', async () => {
  const ctx = await setupE3();
  const token = await ctx.login(D1);
  const { shift, tripId } = await ctx.startFirstTrip(token);
  const guest = await ctx.guest();
  await ctx.link(tripId, { guestSessionId: guest.guestSessionId });
  const other = await ctx.guest();

  await ctx.api.post(`/api/v1/driver/shifts/${shift.id}/incidents`).set(ctx.auth(token))
    .send({ category: 'route', description: 'Desvío por choque en Av. Costanera' }).expect(201);
  // Suspension de una linea: solo cuentas con favoritos.
  const lineId = await ctx.idOf(`SELECT id FROM lines WHERE code = 'DEMO-01'`);
  await ctx.admin.patch(`/admin/lines/${lineId}`, { status: 'suspended' }).expect(200);

  const inbox = await ctx.inbox('/me', guest.token);
  assert.equal(inbox.data.filter((n) => n.type === 'incident').length, 1);
  assert.equal(inbox.data.filter((n) => n.type === 'line_suspended').length, 0);
  // El otro invitado (sin viaje) no ve nada.
  assert.equal((await ctx.inbox('/me', other.token)).data.length, 0);

  const notice = inbox.data[0];
  await ctx.api.post(`/api/v1/me/notifications/${notice.id}/read`).set(ctx.auth(other.token)).expect(404);
  const read = (await ctx.api.post(`/api/v1/me/notifications/${notice.id}/read`).set(ctx.auth(guest.token)).expect(200)).body.data;
  assert.ok(read.readAt);
  const again = (await ctx.api.post(`/api/v1/me/notifications/${notice.id}/read`).set(ctx.auth(guest.token)).expect(200)).body.data;
  assert.equal(again.readAt, read.readAt);
  assert.equal((await ctx.inbox('/me', guest.token)).meta.unreadCount, 0);
});

test('NTF-02: cambio de asignación indica qué cambió; nuevo turno y cancelación avisan', async () => {
  const ctx = await setupE3();
  const d2 = await ctx.idOf(`SELECT id FROM users WHERE email = 'conductor2.demo@voybus.local'`);
  const vb5 = await ctx.idOf(`SELECT id FROM vehicles WHERE code = 'VB-005'`);
  const vb6 = await ctx.idOf(`SELECT id FROM vehicles WHERE code = 'VB-006'`);
  const routeId = await ctx.idOf(`SELECT r.id FROM routes r JOIN lines l ON l.id = r.line_id WHERE l.code = 'DEMO-02' AND r.direction = 'outbound'`);
  const shift = (await ctx.admin.post('/admin/shifts', {
    driverUserId: d2, vehicleId: vb5, plannedStartAt: '2026-11-17T12:00:00.000Z', plannedEndAt: '2026-11-17T18:00:00.000Z',
    toleranceMinutes: 10,
    plannedTrips: [{ routeId, sequence: 1, plannedStartAt: '2026-11-17T12:30:00.000Z', plannedEndAt: '2026-11-17T14:00:00.000Z' }],
  }).expect(201)).body.data;
  await ctx.admin.patch(`/admin/shifts/${shift.id}`, { vehicleId: vb6, toleranceMinutes: 5 }).expect(200);

  const token = await ctx.login('conductor2.demo@voybus.local');
  let inbox = await ctx.inbox('/driver', token);
  assert.ok(inbox.data.some((n) => n.type === 'shift_assigned' && n.targetId === shift.id));
  const change = inbox.data.find((n) => n.type === 'shift_changed');
  assert.match(change.body, /vehículo VB-005 → VB-006/);
  assert.match(change.body, /tolerancia 10 → 5 min/);
  assert.equal(change.targetType, 'shift');

  await ctx.admin.patch(`/admin/shifts/${shift.id}`, { status: 'cancelled' }).expect(200);
  inbox = await ctx.inbox('/driver', token);
  assert.ok(inbox.data.some((n) => n.title === 'Turno cancelado'));
});

test('NTF-02: proximidad de turno y pérdida de GPS sin avisos repetidos', async () => {
  const ctx = await setupE3();
  const d2 = await ctx.idOf(`SELECT id FROM users WHERE email = 'conductor2.demo@voybus.local'`);
  const vb5 = await ctx.idOf(`SELECT id FROM vehicles WHERE code = 'VB-005'`);
  const routeId = await ctx.idOf(`SELECT r.id FROM routes r JOIN lines l ON l.id = r.line_id WHERE l.code = 'DEMO-02' AND r.direction = 'outbound'`);
  await ctx.admin.post('/admin/shifts', {
    driverUserId: d2, vehicleId: vb5, plannedStartAt: '2026-11-17T12:00:00.000Z', plannedEndAt: '2026-11-17T18:00:00.000Z',
    plannedTrips: [{ routeId, sequence: 1, plannedStartAt: '2026-11-17T12:30:00.000Z', plannedEndAt: '2026-11-17T14:00:00.000Z' }],
  }).expect(201);
  const token2 = await ctx.login('conductor2.demo@voybus.local');
  assert.equal((await ctx.inbox('/driver', token2)).data.filter((n) => n.type === 'shift_upcoming').length, 0);
  ctx.clock.set('2026-11-17T11:30:00.000Z');
  const token2b = await ctx.login('conductor2.demo@voybus.local');
  await ctx.inbox('/driver', token2b);
  const upcoming = (await ctx.inbox('/driver', token2b)).data.filter((n) => n.type === 'shift_upcoming');
  assert.equal(upcoming.length, 1);
  assert.match(upcoming[0].body, /30 min/);

  // Perdida de GPS del conductor 1.
  const ctx2 = await setupE3();
  const token = await ctx2.login(D1);
  const { tripId } = await ctx2.startFirstTrip(token);
  await ctx2.sendLocation(token, tripId, ...ROUTE1.nearP001a).expect(201);
  ctx2.clock.advance(90);
  let gps = (await ctx2.inbox('/driver', token)).data.filter((n) => n.type === 'gps_lost');
  assert.equal(gps.length, 1);
  ctx2.clock.advance(300);
  gps = (await ctx2.inbox('/driver', token)).data.filter((n) => n.type === 'gps_lost');
  assert.equal(gps.length, 1, 'la pérdida persistente no genera avisos repetidos');
  // Al reconectar, la brecha corresponde al mismo episodio: no se duplica.
  await ctx2.sendLocation(token, tripId, ...ROUTE1.nearP001b, { advance: 1 }).expect(201);
  assert.equal((await ctx2.inbox('/driver', token)).data.filter((n) => n.type === 'gps_lost').length, 1);
  // Un nuevo corte es otro episodio.
  ctx2.clock.advance(120);
  assert.equal((await ctx2.inbox('/driver', token)).data.filter((n) => n.type === 'gps_lost').length, 2);
});

test('NTF-02: incidencia del recorrido avisa a otros conductores del mismo recorrido', async () => {
  const ctx = await setupE3();
  const d2 = await ctx.idOf(`SELECT id FROM users WHERE email = 'conductor2.demo@voybus.local'`);
  const vb5 = await ctx.idOf(`SELECT id FROM vehicles WHERE code = 'VB-005'`);
  const token = await ctx.login(D1);
  const { shift } = await ctx.startFirstTrip(token);
  const routeId = shift.trips[0].routeId;
  await ctx.admin.post('/admin/shifts', {
    driverUserId: d2, vehicleId: vb5, plannedStartAt: '2026-11-17T12:00:00.000Z', plannedEndAt: '2026-11-17T18:00:00.000Z',
    plannedTrips: [{ routeId, sequence: 1, plannedStartAt: '2026-11-17T12:30:00.000Z', plannedEndAt: '2026-11-17T14:00:00.000Z' }],
  }).expect(201);
  await ctx.api.post(`/api/v1/driver/shifts/${shift.id}/incidents`).set(ctx.auth(token))
    .send({ category: 'route', description: 'Paradero Centro inaccesible' }).expect(201);
  const token2 = await ctx.login('conductor2.demo@voybus.local');
  const notices = (await ctx.inbox('/driver', token2)).data.filter((n) => n.type === 'incident');
  assert.equal(notices.length, 1);
  assert.equal(notices[0].targetType, 'incident');
  // Quien informa no recibe su propio aviso.
  assert.equal((await ctx.inbox('/driver', token)).data.filter((n) => n.type === 'incident').length, 0);
});

test('NTF-03: turnos no iniciados tras la tolerancia y GPS atrasado, sin duplicados; leer no modifica nada', async () => {
  const ctx = await setupE3();
  // Turnos sembrados: inicio 12:00, tolerancia 15 min. A las 12:10 aun no hay aviso.
  ctx.clock.set('2026-11-16T12:10:00.000Z');
  assert.equal((await ctx.inbox('/admin', ctx.adminToken)).data.filter((n) => n.type === 'shift_not_started').length, 0);

  ctx.clock.set('2026-11-16T12:16:00.000Z');
  const token = await ctx.login(D1);
  const { tripId } = await ctx.startFirstTrip(token);
  await ctx.sendLocation(token, tripId, ...ROUTE1.nearP001a).expect(201);
  ctx.clock.advance(60);
  await ctx.inbox('/admin', ctx.adminToken);
  const inbox = await ctx.inbox('/admin', ctx.adminToken);
  const late = inbox.data.filter((n) => n.type === 'shift_not_started');
  assert.equal(late.length, 3, 'tres conductores sembrados no iniciaron (el conductor 1 sí)');
  assert.match(late[0].body, /Conductor Demo/);
  assert.match(late[0].body, /VB-00/);
  assert.equal(late[0].targetType, 'shift');

  const stale = inbox.data.filter((n) => n.type === 'gps_stale');
  assert.equal(stale.length, 1);
  assert.match(stale[0].body, /no implica incumplimiento/);
  assert.equal(stale[0].targetId, tripId);

  const shiftId = late[0].targetId;
  await ctx.api.post(`/api/v1/admin/notifications/${late[0].id}/read`).set(ctx.auth(ctx.adminToken)).expect(200);
  assert.equal((await ctx.db.get('SELECT status FROM shifts WHERE id = ?', [shiftId])).status, 'scheduled');
  assert.equal((await ctx.db.get('SELECT status FROM trips WHERE id = ?', [tripId])).status, 'active');
  const unread = await ctx.inbox('/admin', ctx.adminToken);
  assert.equal(unread.meta.unreadCount, unread.data.length - 1);
  // Otro administrador no puede leer avisos ajenos por id.
  const driverToken = await ctx.login(D1);
  await ctx.api.post(`/api/v1/admin/notifications/${late[0].id}/read`).set(ctx.auth(driverToken)).expect(403);
});
