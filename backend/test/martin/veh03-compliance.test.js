'use strict';

// VEH-03: Cumplimiento de turnos y registro del estado del vehículo.
const test = require('node:test');
const assert = require('node:assert/strict');
const { setupE3 } = require('./support/e3');

const D1 = 'conductor1.demo@voybus.local';

test('VEH-03: al iniciar el turno registra hora real y estado de recepción; observación obligatoria', async () => {
  const ctx = await setupE3();
  const token = await ctx.login(D1);
  const shift = await ctx.myShift(token);
  const url = `/api/v1/driver/shifts/${shift.id}/start`;

  let res = await ctx.api.post(url).set(ctx.auth(token)).send({ condition: 'operational_with_notes' });
  assert.equal(res.status, 400);
  assert.ok(res.body.error.details.notes);
  res = await ctx.api.post(url).set(ctx.auth(token)).send({ condition: 'roto' });
  assert.equal(res.status, 400);
  // Un error de validacion no inicia el turno.
  assert.equal((await ctx.db.get('SELECT status FROM shifts WHERE id = ?', [shift.id])).status, 'scheduled');

  res = await ctx.api.post(url).set(ctx.auth(token))
    .send({ condition: 'operational_with_notes', notes: 'Espejo derecho suelto' }).expect(200);
  const started = res.body.data;
  assert.equal(started.status, 'active');
  assert.equal(started.actualStartAt, ctx.clock.now().toISOString());
  assert.equal(started.compliance.startCondition.condition, 'operational_with_notes');
  assert.equal(started.compliance.startCondition.notes, 'Espejo derecho suelto');

  // El estado declarado actualiza el bus y queda auditado (fecha, conductor, motivo).
  const vehicle = await ctx.db.get(`SELECT id, status FROM vehicles WHERE code = 'VB-001'`);
  assert.equal(vehicle.status, 'operational_with_notes');
  const history = (await ctx.admin.get(`/admin/vehicles/${vehicle.id}/status-history`).expect(200)).body.data;
  assert.equal(history[0].source, 'driver_handover');
  assert.equal(history[0].previousStatus, 'operational');
  assert.match(history[0].reason, /Espejo derecho suelto/);
  assert.equal(history[0].changedBy.fullName, 'Conductor Demo 1');

  // No se registra dos veces la recepcion.
  res = await ctx.api.post(`/api/v1/driver/shifts/${shift.id}/vehicle-condition`).set(ctx.auth(token))
    .send({ phase: 'start', condition: 'operational' });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'CONDITION_ALREADY_RECORDED');
});

test('VEH-03: bus recibido fuera de servicio no puede iniciar viajes y avisa al administrador', async () => {
  const ctx = await setupE3();
  const token = await ctx.login(D1);
  const shift = await ctx.myShift(token);
  await ctx.api.post(`/api/v1/driver/shifts/${shift.id}/start`).set(ctx.auth(token))
    .send({ condition: 'out_of_service', notes: 'No enciende el motor' }).expect(200);
  const res = await ctx.api.post(`/api/v1/driver/shift-trips/${shift.trips[0].shiftTripId}/start`).set(ctx.auth(token));
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'VEHICLE_UNAVAILABLE');

  const adminInbox = await ctx.inbox('/admin', ctx.adminToken);
  const notice = adminInbox.data.find((n) => n.type === 'vehicle_out_of_service');
  assert.ok(notice, 'el administrador recibe el aviso del bus fuera de servicio');
  assert.match(notice.body, /Conductor Demo 1/);
  assert.equal(notice.targetType, 'vehicle');
});

test('VEH-03: el conductor no puede "mejorar" el estado del bus (lo decide el administrador)', async () => {
  const ctx = await setupE3();
  await ctx.db.run(`UPDATE vehicles SET status = 'operational_with_notes' WHERE code = 'VB-001'`);
  const token = await ctx.login(D1);
  const shift = await ctx.myShift(token);
  await ctx.api.post(`/api/v1/driver/shifts/${shift.id}/start`).set(ctx.auth(token))
    .send({ condition: 'operational' }).expect(200);
  assert.equal((await ctx.db.get(`SELECT status FROM vehicles WHERE code = 'VB-001'`)).status, 'operational_with_notes');
});

test('VEH-03: atraso según tolerancia y justificación sin reescribir la hora real', async () => {
  const ctx = await setupE3();
  const token = await ctx.login(D1);
  const shift = await ctx.myShift(token);
  // Turno planificado 12:00 con 15 min de tolerancia; inicia 12:30.
  ctx.clock.set('2026-11-16T12:30:00.000Z');
  const started = (await ctx.api.post(`/api/v1/driver/shifts/${shift.id}/start`).set(ctx.auth(token))
    .send({ condition: 'operational' }).expect(200)).body.data;
  assert.equal(started.punctuality.status, 'late');
  assert.equal(started.punctuality.delayMinutes, 30);

  let res = await ctx.api.post(`/api/v1/driver/shifts/${shift.id}/justification`).set(ctx.auth(token))
    .send({ kind: 'early_finish', reason: 'No corresponde todavía' });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'NOTHING_TO_JUSTIFY');

  res = await ctx.api.post(`/api/v1/driver/shifts/${shift.id}/justification`).set(ctx.auth(token))
    .send({ kind: 'late_start', reason: 'Desvío por corte de tránsito en Av. Argentina' }).expect(201);
  assert.equal(res.body.data.actualStartAt, '2026-11-16T12:30:00.000Z');
  assert.equal(res.body.data.compliance.justifications[0].kind, 'late_start');

  // Termino anticipado (planificado 22:00, termina 13:00) con estado de entrega.
  ctx.clock.set('2026-11-16T13:00:00.000Z');
  res = await ctx.api.post(`/api/v1/driver/shifts/${shift.id}/finish`).set(ctx.auth(token))
    .send({ condition: 'operational_with_notes', notes: 'Ruido en frenos traseros' }).expect(200);
  assert.equal(res.body.data.status, 'completed');
  assert.equal(res.body.data.punctuality.earlyFinish, true);
  assert.equal(res.body.data.compliance.endCondition.condition, 'operational_with_notes');
  res = await ctx.api.post(`/api/v1/driver/shifts/${shift.id}/justification`).set(ctx.auth(token))
    .send({ kind: 'early_finish', reason: 'Indicación de la central por baja demanda' }).expect(201);
  assert.equal(res.body.data.actualEndAt, '2026-11-16T13:00:00.000Z');
  assert.equal(res.body.data.compliance.justifications.length, 2);

  // El administrador ve lo mismo en ADM-03.
  const adminView = (await ctx.admin.get(`/admin/shifts/${shift.id}`).expect(200)).body.data;
  assert.equal(adminView.compliance.justifications.length, 2);
  assert.equal(adminView.compliance.startCondition.condition, 'operational');
});

test('VEH-03: un turno tiene varios viajes; terminar un viaje no cierra el turno', async () => {
  const ctx = await setupE3();
  const token = await ctx.login(D1);
  const { shift, tripId } = await ctx.startFirstTrip(token);
  await ctx.api.post(`/api/v1/driver/trips/${tripId}/finish`).set(ctx.auth(token)).expect(200);
  const current = (await ctx.api.get('/api/v1/driver/shifts').set(ctx.auth(token))).body.data.find((s) => s.id === shift.id);
  assert.equal(current.status, 'active');
  await ctx.api.post(`/api/v1/driver/shift-trips/${shift.trips[1].shiftTripId}/start`).set(ctx.auth(token)).expect(201);
});

test('VEH-03: incidencias del bus o del recorrido quedan disponibles para el administrador', async () => {
  const ctx = await setupE3();
  const token = await ctx.login(D1);
  const shift = await ctx.myShift(token);
  const url = `/api/v1/driver/shifts/${shift.id}/incidents`;

  // Fuera de turno en curso no se informa.
  let res = await ctx.api.post(url).set(ctx.auth(token)).send({ category: 'vehicle', description: 'Luz de freno quemada' });
  assert.equal(res.status, 409);

  await ctx.api.post(`/api/v1/driver/shifts/${shift.id}/start`).set(ctx.auth(token)).send({ condition: 'operational' }).expect(200);
  res = await ctx.api.post(url).set(ctx.auth(token)).send({ category: 'route', description: 'Calle cortada por obras' });
  assert.equal(res.status, 422);
  assert.equal(res.body.error.code, 'ROUTE_REQUIRED');
  res = await ctx.api.post(url).set(ctx.auth(token)).send({ category: 'otro', description: 'x' });
  assert.equal(res.status, 400);

  res = await ctx.api.post(url).set(ctx.auth(token))
    .send({ category: 'vehicle', description: 'Luz de freno quemada', vehicleStatus: 'operational_with_notes' }).expect(201);
  const incident = res.body.data;
  assert.equal(incident.status, 'open');
  assert.equal(incident.vehicle.code, 'VB-001');
  assert.equal(incident.reportedBy.fullName, 'Conductor Demo 1');

  const list = (await ctx.admin.get('/admin/incidents?status=open').expect(200)).body.data;
  assert.ok(list.some((i) => i.id === incident.id));
  assert.equal((await ctx.db.get(`SELECT status FROM vehicles WHERE code = 'VB-001'`)).status, 'operational_with_notes');

  // Otro conductor no puede informar en un turno ajeno; un pasajero no accede.
  const other = await ctx.login('conductor2.demo@voybus.local');
  res = await ctx.api.post(url).set(ctx.auth(other)).send({ category: 'vehicle', description: 'Prueba ajena' });
  assert.equal(res.status, 403);
  const passenger = await ctx.login('pasajero.demo@voybus.local');
  res = await ctx.api.post(url).set(ctx.auth(passenger)).send({ category: 'vehicle', description: 'Prueba pasajero' });
  assert.equal(res.status, 403);
});
