'use strict';

/**
 * VEH-03: cumplimiento de turnos y registro del estado del vehiculo.
 *
 *  - Estado en que el conductor RECIBE (phase=start) y ENTREGA (phase=end) el bus:
 *    operativo, operativo con observaciones o fuera de servicio (observacion obligatoria
 *    si no es "operativo"). Un registro por fase y turno; se conserva fecha, conductor y nota.
 *  - Si el conductor declara un estado peor que el actual, se actualiza `vehicles.status`
 *    con auditoria. Un bus fuera de servicio no puede iniciar viajes (driver.service).
 *    El conductor no puede "mejorar" el estado: eso lo decide el administrador (ADM-02).
 *  - Incidencias del vehiculo o del recorrido durante el turno, visibles para el admin.
 *  - Justificacion de atraso / termino anticipado: se agrega sin modificar las horas reales.
 */
const { badRequest, conflict, forbidden, notFound, unprocessable } = require('../martin-common/http');
const { HANDOVER_CONDITIONS } = require('../martin-common/labels');
const { changeVehicleStatus } = require('../martin-common/vehicleStatus');
const { computePunctuality, loadShift } = require('../martin-common/shifts.repository');
const { loadIncident } = require('../martin-common/incidents');
const { bodyObject, text } = require('../martin-common/support');
const { parseOptionalId } = require('../martin-common/validate');

const INCIDENT_CATEGORIES = ['vehicle', 'route'];
const INCIDENT_VEHICLE_STATUS = ['operational_with_notes', 'out_of_service'];

/** Valida { condition, notes }. Devuelve null si no se envio estado (compatibilidad con Entrega 2). */
function parseCondition(body, { required }) {
  if (!body || body.condition === undefined || body.condition === null) {
    if (required) throw badRequest('VALIDATION_ERROR', 'Indica el estado del vehículo.', { condition: 'Campo obligatorio.' });
    return null;
  }
  if (!HANDOVER_CONDITIONS.includes(body.condition)) {
    throw badRequest('VALIDATION_ERROR', 'Estado del vehículo no válido.', {
      condition: `Debe ser uno de: ${HANDOVER_CONDITIONS.join(', ')}.`,
    });
  }
  const notes = text(body.notes, 'notes', { required: body.condition !== 'operational', min: 3, max: 500 });
  return { condition: body.condition, notes };
}

function createShiftComplianceService({ db, clock }, notifications) {
  const nowIso = () => clock.now().toISOString();

  async function ownShift(actor, shiftId) {
    const shift = await db.get('SELECT * FROM shifts WHERE id = ?', [shiftId]);
    if (!shift) throw notFound('SHIFT_NOT_FOUND', 'El turno no existe.');
    if (shift.driver_user_id !== actor.userId) {
      throw forbidden('NOT_ASSIGNED_DRIVER', 'Este turno está asignado a otro conductor.');
    }
    return shift;
  }

  /**
   * Guarda el estado de recepcion o entrega. Debe llamarse dentro de una transaccion
   * (lo usan startShift, finishShift y el endpoint vehicle-condition).
   */
  async function saveCondition(actor, shift, phase, parsed) {
    const existing = await db.get('SELECT id FROM shift_vehicle_conditions WHERE shift_id = ? AND phase = ?', [
      shift.id, phase,
    ]);
    if (existing) {
      throw conflict('CONDITION_ALREADY_RECORDED',
        phase === 'start' ? 'Ya registraste el estado en que recibiste el vehículo.'
          : 'Ya registraste el estado en que entregaste el vehículo.');
    }
    const at = nowIso();
    await db.run(
      `INSERT INTO shift_vehicle_conditions (shift_id, vehicle_id, driver_user_id, phase, condition, notes, recorded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [shift.id, shift.vehicle_id, actor.userId, phase, parsed.condition, parsed.notes, at],
    );
    if (parsed.condition !== 'operational') {
      await changeVehicleStatus(db, notifications, {
        vehicleId: shift.vehicle_id,
        newStatus: parsed.condition,
        reason: `${phase === 'start' ? 'Recepción' : 'Entrega'} del turno #${shift.id}: ${parsed.notes}`,
        actorUserId: actor.userId,
        source: 'driver_handover',
        shiftId: shift.id,
        at,
        onlyIfWorse: true,
      });
    }
  }

  /** POST /driver/shifts/:shiftId/vehicle-condition { phase, condition, notes } */
  async function recordCondition(actor, shiftId, rawBody) {
    const body = bodyObject(rawBody);
    if (!['start', 'end'].includes(body.phase)) {
      throw badRequest('VALIDATION_ERROR', 'La fase debe ser "start" (recepción) o "end" (entrega).', { phase: 'start | end' });
    }
    const parsed = parseCondition(body, { required: true });
    await db.transaction(async () => {
      const shift = await ownShift(actor, shiftId);
      if (body.phase === 'start' && shift.status !== 'active') {
        throw conflict('SHIFT_NOT_ACTIVE', 'Inicia el turno para registrar el estado en que recibes el vehículo.');
      }
      if (body.phase === 'end' && !['active', 'completed'].includes(shift.status)) {
        throw conflict('SHIFT_NOT_ACTIVE', 'El turno no está en curso ni finalizado.');
      }
      await saveCondition(actor, shift, body.phase, parsed);
    });
    return loadShift(db, clock.now(), shiftId);
  }

  /** POST /driver/shifts/:shiftId/justification { kind, reason } */
  async function addJustification(actor, shiftId, rawBody) {
    const body = bodyObject(rawBody);
    if (!['late_start', 'early_finish'].includes(body.kind)) {
      throw badRequest('VALIDATION_ERROR', 'El tipo debe ser "late_start" o "early_finish".', { kind: 'late_start | early_finish' });
    }
    const reason = text(body.reason, 'reason', { min: 5, max: 500 });
    await db.transaction(async () => {
      const shift = await ownShift(actor, shiftId);
      const punctuality = computePunctuality(shift, clock.now());
      if (body.kind === 'late_start' && !['late', 'not_started_late'].includes(punctuality.status)) {
        throw conflict('NOTHING_TO_JUSTIFY', 'El turno no registra un atraso fuera de la tolerancia.');
      }
      if (body.kind === 'early_finish' && !punctuality.earlyFinish) {
        throw conflict('NOTHING_TO_JUSTIFY', 'El turno no registra un término anticipado fuera de la tolerancia.');
      }
      // Solo se agrega un registro: actual_start_at / actual_end_at se conservan intactos.
      await db.run(
        `INSERT INTO shift_justifications (shift_id, driver_user_id, kind, reason, created_at) VALUES (?, ?, ?, ?, ?)`,
        [shiftId, actor.userId, body.kind, reason, nowIso()],
      );
    });
    return loadShift(db, clock.now(), shiftId);
  }

  /** POST /driver/shifts/:shiftId/incidents { category, description, shiftTripId?, vehicleStatus? } */
  async function reportIncident(actor, shiftId, rawBody) {
    const body = bodyObject(rawBody);
    if (!INCIDENT_CATEGORIES.includes(body.category)) {
      throw badRequest('VALIDATION_ERROR', 'La categoría debe ser "vehicle" o "route".', { category: 'vehicle | route' });
    }
    const description = text(body.description, 'description', { min: 5, max: 500 });
    const shiftTripId = parseOptionalId(body.shiftTripId, 'shiftTripId');
    if (body.vehicleStatus !== undefined && body.vehicleStatus !== null &&
        !INCIDENT_VEHICLE_STATUS.includes(body.vehicleStatus)) {
      throw badRequest('VALIDATION_ERROR', 'Estado del vehículo no válido.', {
        vehicleStatus: INCIDENT_VEHICLE_STATUS.join(' | '),
      });
    }

    const incidentId = await db.transaction(async () => {
      const shift = await ownShift(actor, shiftId);
      if (shift.status !== 'active') {
        throw conflict('SHIFT_NOT_ACTIVE', 'Las incidencias se informan durante un turno en curso.');
      }
      // Viaje de referencia: el indicado (si es del turno) o el viaje activo.
      const trip = await db.get(
        `SELECT st.id AS shift_trip_id, st.route_id, t.id AS trip_id, t.status
           FROM shift_trips st LEFT JOIN trips t ON t.shift_trip_id = st.id
          WHERE st.shift_id = ? AND (st.id = ? OR (? IS NULL AND t.status = 'active'))
          ORDER BY st.sequence LIMIT 1`,
        [shiftId, shiftTripId, shiftTripId],
      );
      if (shiftTripId && !trip) {
        throw unprocessable('TRIP_NOT_IN_SHIFT', 'El viaje indicado no pertenece a este turno.');
      }
      if (body.category === 'route' && !trip) {
        throw unprocessable('ROUTE_REQUIRED', 'Indica el viaje del recorrido afectado o inicia un viaje.');
      }
      const at = nowIso();
      const result = await db.run(
        `INSERT INTO incidents (category, description, shift_id, trip_id, vehicle_id, route_id, reported_by_user_id,
                                status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)`,
        [body.category, description, shiftId, trip && trip.status === 'active' ? trip.trip_id : null,
          shift.vehicle_id, trip ? trip.route_id : null, actor.userId, at],
      );
      const id = Number(result.lastInsertRowid);
      await notifications.emitIncidentCreated(await db.get('SELECT * FROM incidents WHERE id = ?', [id]));
      if (body.vehicleStatus) {
        await changeVehicleStatus(db, notifications, {
          vehicleId: shift.vehicle_id,
          newStatus: body.vehicleStatus,
          reason: `Incidencia #${id}: ${description}`,
          actorUserId: actor.userId,
          source: 'driver_incident',
          shiftId,
          at,
          onlyIfWorse: true,
        });
      }
      return id;
    });
    return loadIncident(db, incidentId);
  }

  return { parseCondition, saveCondition, recordCondition, addJustification, reportIncident };
}

module.exports = { createShiftComplianceService, parseCondition };
