'use strict';

// ADM-02: Gestión de conductores y vehículos.
const test = require('node:test');
const assert = require('node:assert/strict');
const { setupE3 } = require('./support/e3');

const newDriver = (overrides = {}) => ({
  fullName: 'Conductora Nueva', email: 'nueva.conductora@voybus.local', employeeCode: 'cond-100',
  phone: '+56 9 1234 5678', password: 'Clave.Segura9', ...overrides,
});

test('ADM-02: solo el administrador gestiona conductores y vehículos (401/403)', async () => {
  const ctx = await setupE3();
  await ctx.api.post('/api/v1/admin/drivers').send(newDriver()).expect(401);
  const passenger = await ctx.login('pasajero.demo@voybus.local');
  await ctx.api.post('/api/v1/admin/drivers').set(ctx.auth(passenger)).send(newDriver()).expect(403);
  const driver = await ctx.login('conductor1.demo@voybus.local');
  await ctx.api.post('/api/v1/admin/vehicles/1/status').set(ctx.auth(driver)).send({ status: 'maintenance', reason: 'x' }).expect(403);
});

test('ADM-02: registra un conductor con identificador único, contacto y contraseña con hash', async () => {
  const ctx = await setupE3();
  const res = await ctx.admin.post('/admin/drivers', newDriver()).expect(201);
  const driver = res.body.data;
  assert.equal(driver.employeeCode, 'COND-100');
  assert.equal(driver.phone, '+56 9 1234 5678');
  assert.equal(driver.enabled, true);
  assert.equal(driver.password, undefined);
  assert.equal(JSON.stringify(res.body).includes('Clave.Segura9'), false);

  const stored = await ctx.db.get('SELECT role, password_hash, verified_at FROM users WHERE id = ?', [driver.id]);
  assert.equal(stored.role, 'driver');
  assert.notEqual(stored.password_hash, 'Clave.Segura9');
  assert.ok(stored.verified_at);
  // La cuenta creada puede iniciar sesion como conductor.
  const login = await ctx.api.post('/api/v1/auth/login').send({ email: 'nueva.conductora@voybus.local', password: 'Clave.Segura9' }).expect(200);
  assert.equal(login.body.data.user.role, 'driver');

  // Duplicados y validaciones.
  let dup = await ctx.admin.post('/admin/drivers', newDriver({ email: 'otro@voybus.local' }));
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error.code, 'EMPLOYEE_CODE_TAKEN');
  dup = await ctx.admin.post('/admin/drivers', newDriver({ employeeCode: 'COND-101' }));
  assert.equal(dup.body.error.code, 'EMAIL_TAKEN');
  const bad = await ctx.admin.post('/admin/drivers', newDriver({ email: 'no-es-correo', password: 'corta', employeeCode: '??' }));
  assert.equal(bad.status, 400);
  assert.ok(bad.body.error.details.email && bad.body.error.details.password && bad.body.error.details.employeeCode);
  const role = await ctx.admin.post('/admin/drivers', newDriver({ email: 'x@voybus.local', employeeCode: 'COND-102', role: 'admin' }));
  assert.equal(role.status, 400);
});

test('ADM-02: deshabilitar un conductor impide asignarle turnos; no si está en un turno en curso', async () => {
  const ctx = await setupE3();
  const created = (await ctx.admin.post('/admin/drivers', newDriver()).expect(201)).body.data;
  await ctx.admin.patch(`/admin/drivers/${created.id}`, { enabled: false, phone: '+56 9 8765 4321' }).expect(200);
  const vehicleId = await ctx.idOf(`SELECT id FROM vehicles WHERE code = 'VB-006'`);
  const routeId = await ctx.idOf(`SELECT r.id FROM routes r JOIN lines l ON l.id = r.line_id WHERE l.code = 'DEMO-01' AND r.direction = 'outbound'`);
  const res = await ctx.admin.post('/admin/shifts', {
    driverUserId: created.id, vehicleId, plannedStartAt: '2026-11-17T12:00:00.000Z', plannedEndAt: '2026-11-17T16:00:00.000Z',
    plannedTrips: [{ routeId, sequence: 1, plannedStartAt: '2026-11-17T12:10:00.000Z', plannedEndAt: '2026-11-17T13:30:00.000Z' }],
  });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'DRIVER_UNAVAILABLE');

  // Conductor con turno en curso.
  const token = await ctx.login('conductor1.demo@voybus.local');
  await ctx.startFirstTrip(token);
  const d1 = await ctx.idOf(`SELECT id FROM users WHERE email = 'conductor1.demo@voybus.local'`);
  const blocked = await ctx.admin.patch(`/admin/drivers/${d1}`, { enabled: false });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.error.code, 'DRIVER_ON_ACTIVE_SHIFT');

  const history = (await ctx.admin.get(`/admin/audit-log?entityType=driver&entityId=${created.id}`).expect(200)).body.data;
  assert.equal(history[0].action, 'updated');
  assert.deepEqual(history[0].changes.enabled, { from: true, to: false });
});

test('ADM-02: vehículos con código y patente únicos; capacidad válida', async () => {
  const ctx = await setupE3();
  const res = await ctx.admin.post('/admin/vehicles', { code: 'vb-020', plate: 'ab-cd 12', capacity: 50 }).expect(201);
  assert.equal(res.body.data.code, 'VB-020');
  assert.equal(res.body.data.plate, 'ABCD12');
  assert.equal(res.body.data.status, 'operational');
  let dup = await ctx.admin.post('/admin/vehicles', { code: 'VB-021', plate: 'ABCD12', capacity: 50 });
  assert.equal(dup.body.error.code, 'PLATE_TAKEN');
  dup = await ctx.admin.post('/admin/vehicles', { code: 'VB-001', plate: 'ZZZZ99', capacity: 50 });
  assert.equal(dup.body.error.code, 'VEHICLE_CODE_TAKEN');
  const bad = await ctx.admin.post('/admin/vehicles', { code: 'VB-022', plate: 'ZZZZ98', capacity: 0 });
  assert.equal(bad.status, 400);
  // El estado no se cambia por PATCH (requiere motivo y auditoria).
  const patch = await ctx.admin.patch(`/admin/vehicles/${res.body.data.id}`, { status: 'maintenance' });
  assert.equal(patch.status, 400);
  await ctx.admin.patch(`/admin/vehicles/${res.body.data.id}`, { capacity: 55, enabled: false }).expect(200);
  const list = (await ctx.admin.get('/admin/vehicles').expect(200)).body.data;
  const vb20 = list.find((v) => v.code === 'VB-020');
  assert.equal(vb20.capacity, 55);
  assert.equal(vb20.assignable, false);
});

test('ADM-02: cambio de estado auditado (fecha, responsable, motivo), avisa al conductor y bloquea viajes', async () => {
  const ctx = await setupE3();
  const vehicleId = await ctx.idOf(`SELECT id FROM vehicles WHERE code = 'VB-001'`);
  let res = await ctx.admin.post(`/admin/vehicles/${vehicleId}/status`, { status: 'maintenance' });
  assert.equal(res.status, 400);
  res = await ctx.admin.post(`/admin/vehicles/${vehicleId}/status`, { status: 'maintenance', reason: 'Cambio de neumáticos' }).expect(201);
  assert.equal(res.body.data.vehicle.status, 'maintenance');
  res = await ctx.admin.post(`/admin/vehicles/${vehicleId}/status`, { status: 'maintenance', reason: 'Otra vez' });
  assert.equal(res.body.error.code, 'STATUS_UNCHANGED');

  const history = (await ctx.admin.get(`/admin/vehicles/${vehicleId}/status-history`).expect(200)).body.data;
  assert.equal(history.length, 1);
  assert.equal(history[0].previousStatus, 'operational');
  assert.equal(history[0].newStatus, 'maintenance');
  assert.equal(history[0].reason, 'Cambio de neumáticos');
  assert.equal(history[0].source, 'admin');
  assert.equal(history[0].changedBy.fullName, 'Administrador Demo');
  assert.ok(history[0].createdAt);

  // NTF-02: el conductor asignado recibe el aviso del cambio de estado.
  const token = await ctx.login('conductor1.demo@voybus.local');
  const inbox = await ctx.inbox('/driver', token);
  const notice = inbox.data.find((n) => n.type === 'vehicle_status');
  assert.match(notice.body, /En mantenimiento/);
  assert.match(notice.body, /Cambio de neumáticos/);

  // VEH-01: el bus en mantenimiento no puede iniciar viajes.
  const shift = await ctx.myShift(token);
  await ctx.api.post(`/api/v1/driver/shifts/${shift.id}/start`).set(ctx.auth(token)).expect(200);
  const trip = await ctx.api.post(`/api/v1/driver/shift-trips/${shift.trips[0].shiftTripId}/start`).set(ctx.auth(token));
  assert.equal(trip.body.error.code, 'VEHICLE_UNAVAILABLE');

  // ADM-03: tampoco se le asignan turnos nuevos.
  const detail = (await ctx.admin.get(`/admin/vehicles/${vehicleId}`).expect(200)).body.data;
  assert.equal(detail.assignable, false);
  assert.equal(detail.statusHistory.length, 1);
});

test('ADM-02: consulta y resolución de incidencias; leer el aviso no la resuelve', async () => {
  const ctx = await setupE3();
  const token = await ctx.login('conductor1.demo@voybus.local');
  const shift = await ctx.myShift(token);
  await ctx.api.post(`/api/v1/driver/shifts/${shift.id}/start`).set(ctx.auth(token)).expect(200);
  const incident = (await ctx.api.post(`/api/v1/driver/shifts/${shift.id}/incidents`).set(ctx.auth(token))
    .send({ category: 'vehicle', description: 'Puerta trasera no cierra bien' }).expect(201)).body.data;

  const inbox = await ctx.inbox('/admin', ctx.adminToken);
  const notice = inbox.data.find((n) => n.type === 'incident_new' && n.targetId === incident.id);
  await ctx.admin.post(`/admin/notifications/${notice.id}/read`).expect(200);
  assert.equal((await ctx.admin.get(`/admin/incidents/${incident.id}`).expect(200)).body.data.status, 'open');

  let res = await ctx.admin.post(`/admin/incidents/${incident.id}/resolve`, {});
  assert.equal(res.status, 400);
  res = await ctx.admin.post(`/admin/incidents/${incident.id}/resolve`, { resolutionNotes: 'Taller ajustó la bisagra' }).expect(200);
  assert.equal(res.body.data.status, 'resolved');
  assert.equal(res.body.data.resolvedBy.fullName, 'Administrador Demo');
  res = await ctx.admin.post(`/admin/incidents/${incident.id}/resolve`, { resolutionNotes: 'Otra vez' });
  assert.equal(res.body.error.code, 'INCIDENT_ALREADY_RESOLVED');
  const vehicleDetail = (await ctx.admin.get(`/admin/vehicles/${incident.vehicle.id}`).expect(200)).body.data;
  assert.equal(vehicleDetail.incidents[0].id, incident.id);
});
