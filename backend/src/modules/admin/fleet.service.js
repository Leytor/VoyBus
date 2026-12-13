'use strict';

/**
 * ADM-02: gestion de conductores y vehiculos.
 *
 *  - Conductores = `users` con role='driver' (nunca por registro publico) + `driver_profiles`
 *    (identificador unico y contacto). La contrasena inicial se guarda con `hashPassword`
 *    de la autenticacion compartida; nunca en texto plano ni en respuestas.
 *  - Vehiculos: codigo y patente unicos, capacidad, disponibilidad (`enabled`) y estado
 *    operativo. Cada cambio de estado se audita en `vehicle_status_history`
 *    (fecha, responsable y motivo) y avisa al conductor asignado (NTF-02).
 *  - Incidencias informadas por conductores: consulta y resolucion explicita.
 *  - Estos datos alimentan las validaciones de ADM-03 (turnos) y VEH-01 (inicio de viaje).
 */
const { badRequest, conflict, notFound } = require('../martin-common/http');
const { VEHICLE_STATUSES } = require('../martin-common/labels');
const { changeVehicleStatus, mapStatusHistory } = require('../martin-common/vehicleStatus');
const { loadIncidents, loadIncident } = require('../martin-common/incidents');
const { bodyObject, diff, recordAudit, text } = require('../martin-common/support');
const { parseOptionalId } = require('../martin-common/validate');
const { applyOperationsUpgrade } = require('../martin-common/operations.upgrade');
const { createNotificationsService } = require('../notifications/notifications.service');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const EMPLOYEE_CODE = /^[A-Z0-9-]{3,20}$/;
const PHONE = /^\+?[0-9 ]{8,16}$/;
const VEHICLE_CODE = /^[A-Z0-9-]{3,32}$/;
const PLATE = /^[A-Z0-9]{5,8}$/;

function validationError(errors) {
  if (Object.keys(errors).length) throw badRequest('VALIDATION_ERROR', 'Hay campos con formato inválido.', errors);
}

function mapDriver(row) {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    employeeCode: row.employee_code || null,
    phone: row.phone || null,
    enabled: row.enabled === 1,
    createdAt: row.created_at,
  };
}

function mapVehicle(row) {
  return {
    id: row.id,
    code: row.code,
    plate: row.plate,
    capacity: row.capacity,
    status: row.status,
    enabled: row.enabled === 1,
    assignable: row.enabled === 1 && ['operational', 'operational_with_notes'].includes(row.status),
    openIncidents: Number(row.open_incidents || 0),
  };
}

function createFleetService({ db, clock, config, hashPassword }) {
  applyOperationsUpgrade(db);
  const notifications = createNotificationsService({ db, clock, config });
  const nowIso = () => clock.now().toISOString();

  // --------------------------------------------------------------- conductores

  const DRIVER_SELECT = `SELECT u.id, u.full_name, u.email, u.enabled, u.created_at, p.employee_code, p.phone
                           FROM users u LEFT JOIN driver_profiles p ON p.user_id = u.id`;

  async function listDrivers() {
    const rows = await db.all(`${DRIVER_SELECT} WHERE u.role = 'driver' ORDER BY u.full_name`);
    return rows.map(mapDriver);
  }

  async function getDriver(driverId) {
    const row = await db.get(`${DRIVER_SELECT} WHERE u.id = ? AND u.role = 'driver'`, [driverId]);
    if (!row) throw notFound('DRIVER_NOT_FOUND', 'El conductor no existe.');
    return mapDriver(row);
  }

  function parseDriver(raw, { partial }) {
    const body = bodyObject(raw);
    const errors = {};
    const out = {};
    const has = (key) => body[key] !== undefined;
    if (has('fullName') || !partial) {
      try { out.fullName = text(body.fullName, 'fullName', { min: 3, max: 80 }); } catch (e) { errors.fullName = 'Entre 3 y 80 caracteres.'; }
    }
    if (has('email') || !partial) {
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (!EMAIL.test(email) || email.length > 254) errors.email = 'Correo electrónico no válido.';
      else out.email = email;
    }
    if (has('employeeCode') || !partial) {
      const code = typeof body.employeeCode === 'string' ? body.employeeCode.trim().toUpperCase() : '';
      if (!EMPLOYEE_CODE.test(code)) errors.employeeCode = 'De 3 a 20 letras, números o guiones.';
      else out.employeeCode = code;
    }
    if (has('phone')) {
      if (body.phone === null || body.phone === '') out.phone = null;
      else if (typeof body.phone !== 'string' || !PHONE.test(body.phone.trim())) errors.phone = 'Teléfono de 8 a 16 dígitos.';
      else out.phone = body.phone.trim();
    }
    if (has('enabled')) {
      if (typeof body.enabled !== 'boolean') errors.enabled = 'Debe ser verdadero o falso.';
      else out.enabled = body.enabled;
    }
    if (has('password') || !partial) {
      const pwd = body.password;
      if (typeof pwd !== 'string' || pwd.length < 8 || pwd.length > 128 || !/[A-Za-z]/.test(pwd) || !/[0-9]/.test(pwd)) {
        errors.password = 'Mínimo 8 caracteres, con letras y números.';
      } else out.password = pwd;
    }
    if (has('role') && body.role !== 'driver') errors.role = 'Este módulo solo gestiona conductores.';
    validationError(errors);
    return out;
  }

  async function assertDriverUnique({ email, employeeCode }, excludeId = 0) {
    if (email) {
      const taken = await db.get('SELECT id FROM users WHERE lower(email) = ? AND id <> ?', [email, excludeId]);
      if (taken) throw conflict('EMAIL_TAKEN', 'Ya existe una cuenta con ese correo.', { field: 'email' });
    }
    if (employeeCode) {
      const taken = await db.get('SELECT user_id FROM driver_profiles WHERE employee_code = ? AND user_id <> ?', [
        employeeCode, excludeId,
      ]);
      if (taken) throw conflict('EMPLOYEE_CODE_TAKEN', 'El identificador de conductor ya está en uso.', { field: 'employeeCode' });
    }
  }

  async function createDriver(actor, raw) {
    const input = parseDriver(raw, { partial: false });
    const passwordHash = await hashPassword(input.password);
    const id = await db.transaction(async () => {
      await assertDriverUnique(input);
      const at = nowIso();
      // Cuenta creada y verificada por el administrador; el registro publico solo crea pasajeros.
      const result = await db.run(
        `INSERT INTO users (full_name, email, password_hash, role, enabled, verified_at, created_at)
         VALUES (?, ?, ?, 'driver', ?, ?, ?)`,
        [input.fullName, input.email, passwordHash, input.enabled === false ? 0 : 1, at, at],
      );
      const userId = Number(result.lastInsertRowid);
      await db.run('INSERT INTO driver_profiles (user_id, employee_code, phone, updated_at) VALUES (?, ?, ?, ?)', [
        userId, input.employeeCode, input.phone || null, at,
      ]);
      await recordAudit(db, {
        entityType: 'driver', entityId: userId, action: 'created', actorUserId: actor.userId, at,
        changes: { fullName: input.fullName, email: input.email, employeeCode: input.employeeCode, phone: input.phone || null },
      });
      return userId;
    });
    return getDriver(id);
  }

  async function updateDriver(actor, driverId, raw) {
    const input = parseDriver(raw, { partial: true });
    if (!Object.keys(input).length) throw badRequest('VALIDATION_ERROR', 'No se indicaron cambios.');
    const passwordHash = input.password ? await hashPassword(input.password) : null;
    await db.transaction(async () => {
      const current = await getDriver(driverId);
      await assertDriverUnique(input, driverId);
      if (input.enabled === false && current.enabled) {
        const active = await db.get(
          `SELECT s.id FROM shifts s WHERE s.driver_user_id = ? AND s.status = 'active'`, [driverId],
        );
        if (active) {
          throw conflict('DRIVER_ON_ACTIVE_SHIFT', 'El conductor tiene un turno en curso; finalízalo antes de deshabilitarlo.', {
            shiftId: active.id,
          });
        }
      }
      const at = nowIso();
      const next = {
        fullName: input.fullName ?? current.fullName,
        email: input.email ?? current.email,
        enabled: input.enabled ?? current.enabled,
        employeeCode: input.employeeCode ?? current.employeeCode,
        phone: input.phone !== undefined ? input.phone : current.phone,
      };
      await db.run('UPDATE users SET full_name = ?, email = ?, enabled = ? WHERE id = ?', [
        next.fullName, next.email, next.enabled ? 1 : 0, driverId,
      ]);
      if (passwordHash) await db.run('UPDATE users SET password_hash = ? WHERE id = ?', [passwordHash, driverId]);
      await db.run(
        `INSERT INTO driver_profiles (user_id, employee_code, phone, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET employee_code = excluded.employee_code, phone = excluded.phone,
                                            updated_at = excluded.updated_at`,
        [driverId, next.employeeCode, next.phone, at],
      );
      const changes = diff(current, { ...next, password: undefined });
      if (passwordHash) changes.password = { from: '***', to: '***' };
      await recordAudit(db, { entityType: 'driver', entityId: driverId, action: 'updated', actorUserId: actor.userId, changes, at });
    });
    return getDriver(driverId);
  }

  // ---------------------------------------------------------------- vehiculos

  const VEHICLE_SELECT = `SELECT v.*, (SELECT COUNT(*) FROM incidents i WHERE i.vehicle_id = v.id AND i.status = 'open')
                            AS open_incidents FROM vehicles v`;

  async function listVehicles() {
    return (await db.all(`${VEHICLE_SELECT} ORDER BY v.code`)).map(mapVehicle);
  }

  async function getVehicle(vehicleId) {
    const row = await db.get(`${VEHICLE_SELECT} WHERE v.id = ?`, [vehicleId]);
    if (!row) throw notFound('VEHICLE_NOT_FOUND', 'El vehículo no existe.');
    return mapVehicle(row);
  }

  /** Detalle: datos, historial de estados e incidencias recientes. */
  async function getVehicleDetail(vehicleId) {
    const vehicle = await getVehicle(vehicleId);
    return {
      ...vehicle,
      statusHistory: await statusHistory(vehicleId),
      incidents: await loadIncidents(db, 'WHERE i.vehicle_id = ?', [vehicleId], 'ORDER BY i.created_at DESC, i.id DESC LIMIT 50'),
    };
  }

  function parseVehicle(raw, { partial }) {
    const body = bodyObject(raw);
    const errors = {};
    const out = {};
    const has = (key) => body[key] !== undefined;
    if (has('code') || !partial) {
      const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
      if (!VEHICLE_CODE.test(code)) errors.code = 'De 3 a 32 letras, números o guiones.';
      else out.code = code;
    }
    if (has('plate') || !partial) {
      const plate = typeof body.plate === 'string' ? body.plate.replace(/[\s.-]/g, '').toUpperCase() : '';
      if (!PLATE.test(plate)) errors.plate = 'Patente de 5 a 8 letras o números.';
      else out.plate = plate;
    }
    if (has('capacity') || !partial) {
      if (!Number.isSafeInteger(body.capacity) || body.capacity < 1 || body.capacity > 300) errors.capacity = 'Entero entre 1 y 300.';
      else out.capacity = body.capacity;
    }
    if (has('enabled')) {
      if (typeof body.enabled !== 'boolean') errors.enabled = 'Debe ser verdadero o falso.';
      else out.enabled = body.enabled;
    }
    if (has('status')) {
      if (partial) errors.status = 'Usa POST /admin/vehicles/:vehicleId/status para cambiar el estado con su motivo.';
      else if (!VEHICLE_STATUSES.includes(body.status)) errors.status = `Debe ser uno de: ${VEHICLE_STATUSES.join(', ')}.`;
      else out.status = body.status;
    }
    validationError(errors);
    return out;
  }

  async function assertVehicleUnique({ code, plate }, excludeId = 0) {
    if (code && await db.get('SELECT id FROM vehicles WHERE code = ? AND id <> ?', [code, excludeId])) {
      throw conflict('VEHICLE_CODE_TAKEN', 'Ya existe un vehículo con ese código.', { field: 'code' });
    }
    if (plate && await db.get('SELECT id FROM vehicles WHERE plate = ? AND id <> ?', [plate, excludeId])) {
      throw conflict('PLATE_TAKEN', 'Ya existe un vehículo con esa patente.', { field: 'plate' });
    }
  }

  async function createVehicle(actor, raw) {
    const input = parseVehicle(raw, { partial: false });
    const id = await db.transaction(async () => {
      await assertVehicleUnique(input);
      const at = nowIso();
      const result = await db.run(
        'INSERT INTO vehicles (code, plate, capacity, status, enabled) VALUES (?, ?, ?, ?, ?)',
        [input.code, input.plate, input.capacity, input.status || 'operational', input.enabled === false ? 0 : 1],
      );
      const vehicleId = Number(result.lastInsertRowid);
      await recordAudit(db, { entityType: 'vehicle', entityId: vehicleId, action: 'created', actorUserId: actor.userId, changes: input, at });
      return vehicleId;
    });
    return getVehicle(id);
  }

  async function updateVehicle(actor, vehicleId, raw) {
    const input = parseVehicle(raw, { partial: true });
    if (!Object.keys(input).length) throw badRequest('VALIDATION_ERROR', 'No se indicaron cambios.');
    await db.transaction(async () => {
      const current = await getVehicle(vehicleId);
      await assertVehicleUnique(input, vehicleId);
      if (input.enabled === false && current.enabled) {
        const trip = await activeTripOfVehicle(vehicleId);
        if (trip) {
          throw conflict('VEHICLE_IN_USE', 'El vehículo está realizando un viaje; espera a que finalice para deshabilitarlo.', {
            tripId: trip.id,
          });
        }
      }
      const next = {
        code: input.code ?? current.code,
        plate: input.plate ?? current.plate,
        capacity: input.capacity ?? current.capacity,
        enabled: input.enabled ?? current.enabled,
      };
      await db.run('UPDATE vehicles SET code = ?, plate = ?, capacity = ?, enabled = ? WHERE id = ?', [
        next.code, next.plate, next.capacity, next.enabled ? 1 : 0, vehicleId,
      ]);
      await recordAudit(db, {
        entityType: 'vehicle', entityId: vehicleId, action: 'updated', actorUserId: actor.userId,
        changes: diff(current, next), at: nowIso(),
      });
    });
    return getVehicle(vehicleId);
  }

  async function activeTripOfVehicle(vehicleId) {
    return db.get(
      `SELECT t.id FROM trips t JOIN shift_trips st ON st.id = t.shift_trip_id JOIN shifts s ON s.id = st.shift_id
        WHERE s.vehicle_id = ? AND t.status = 'active'`,
      [vehicleId],
    );
  }

  /** POST /admin/vehicles/:vehicleId/status { status, reason } con auditoria. */
  async function changeStatus(actor, vehicleId, raw) {
    const body = bodyObject(raw);
    if (!VEHICLE_STATUSES.includes(body.status)) {
      throw badRequest('VALIDATION_ERROR', 'Estado no válido.', { status: VEHICLE_STATUSES.join(' | ') });
    }
    const reason = text(body.reason, 'reason', { min: 3, max: 500 });
    const history = await db.transaction(async () => {
      await getVehicle(vehicleId);
      const row = await changeVehicleStatus(db, notifications, {
        vehicleId, newStatus: body.status, reason, actorUserId: actor.userId, source: 'admin', at: nowIso(),
      });
      if (!row) throw conflict('STATUS_UNCHANGED', 'El vehículo ya tiene ese estado.');
      return row;
    });
    const trip = await activeTripOfVehicle(vehicleId);
    return {
      vehicle: await getVehicle(vehicleId),
      change: mapStatusHistory({ ...history, changed_by_name: null }),
      // El viaje en curso no se interrumpe; el bus no podra iniciar otros viajes si no esta operativo.
      activeTripId: trip ? trip.id : null,
    };
  }

  async function statusHistory(vehicleId) {
    const rows = await db.all(
      `SELECT h.*, u.full_name AS changed_by_name FROM vehicle_status_history h
         LEFT JOIN users u ON u.id = h.changed_by_user_id
        WHERE h.vehicle_id = ? ORDER BY h.created_at DESC, h.id DESC`,
      [vehicleId],
    );
    return rows.map(mapStatusHistory);
  }

  async function getStatusHistory(vehicleId) {
    await getVehicle(vehicleId);
    return statusHistory(vehicleId);
  }

  // -------------------------------------------------------------- incidencias

  async function listIncidents(query = {}) {
    const where = [];
    const params = [];
    if (query.status !== undefined) {
      if (!['open', 'resolved'].includes(query.status)) {
        throw badRequest('VALIDATION_ERROR', 'El estado debe ser "open" o "resolved".', { status: 'open | resolved' });
      }
      where.push('i.status = ?');
      params.push(query.status);
    }
    const vehicleId = parseOptionalId(query.vehicleId, 'vehicleId');
    if (vehicleId) { where.push('i.vehicle_id = ?'); params.push(vehicleId); }
    const shiftId = parseOptionalId(query.shiftId, 'shiftId');
    if (shiftId) { where.push('i.shift_id = ?'); params.push(shiftId); }
    return loadIncidents(db, where.length ? `WHERE ${where.join(' AND ')}` : '', params);
  }

  async function getIncident(incidentId) {
    const incident = await loadIncident(db, incidentId);
    if (!incident) throw notFound('INCIDENT_NOT_FOUND', 'La incidencia no existe.');
    return incident;
  }

  /** Resolucion explicita (marcar un aviso como leido NO resuelve la incidencia). */
  async function resolveIncident(actor, incidentId, raw) {
    const body = bodyObject(raw || {});
    const notes = text(body.resolutionNotes, 'resolutionNotes', { min: 3, max: 500 });
    await db.transaction(async () => {
      const incident = await getIncident(incidentId);
      if (incident.status === 'resolved') throw conflict('INCIDENT_ALREADY_RESOLVED', 'La incidencia ya fue resuelta.');
      const at = nowIso();
      await db.run(
        `UPDATE incidents SET status = 'resolved', resolution_notes = ?, resolved_by_user_id = ?, resolved_at = ? WHERE id = ?`,
        [notes, actor.userId, at, incidentId],
      );
      await recordAudit(db, {
        entityType: 'incident', entityId: incidentId, action: 'resolved', actorUserId: actor.userId,
        changes: { resolutionNotes: notes }, at,
      });
    });
    return getIncident(incidentId);
  }

  return {
    listDrivers, getDriver, createDriver, updateDriver,
    listVehicles, getVehicle, getVehicleDetail, createVehicle, updateVehicle, changeStatus, getStatusHistory,
    listIncidents, getIncident, resolveIncident,
  };
}

module.exports = { createFleetService };
