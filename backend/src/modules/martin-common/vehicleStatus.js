'use strict';

/**
 * Cambio de estado de un vehiculo con auditoria (ADM-02 y VEH-03).
 * Toda modificacion de `vehicles.status` de los modulos de Martin pasa por aqui:
 * conserva estado anterior, nuevo, motivo, responsable, origen y fecha, y genera
 * los avisos NTF-02/NTF-03 correspondientes. Debe llamarse dentro de una transaccion.
 */
const { notFound } = require('./http');

/** Gravedad para cambios declarados por conductores: solo pueden empeorar el estado. */
const SEVERITY = { operational: 0, operational_with_notes: 1, maintenance: 2, out_of_service: 3 };

async function changeVehicleStatus(db, notifications, {
  vehicleId, newStatus, reason, actorUserId, source, shiftId = null, at, onlyIfWorse = false,
}) {
  const vehicle = await db.get('SELECT id, status FROM vehicles WHERE id = ?', [vehicleId]);
  if (!vehicle) throw notFound('VEHICLE_NOT_FOUND', 'El vehículo no existe.');
  if (vehicle.status === newStatus) return null;
  if (onlyIfWorse && SEVERITY[newStatus] <= SEVERITY[vehicle.status]) return null;

  await db.run('UPDATE vehicles SET status = ? WHERE id = ?', [newStatus, vehicleId]);
  const result = await db.run(
    `INSERT INTO vehicle_status_history
       (vehicle_id, previous_status, new_status, reason, changed_by_user_id, source, shift_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [vehicleId, vehicle.status, newStatus, reason, actorUserId, source, shiftId, at],
  );
  const history = await db.get('SELECT * FROM vehicle_status_history WHERE id = ?', [Number(result.lastInsertRowid)]);
  if (notifications) await notifications.emitVehicleStatusChanged(history);
  return history;
}

function mapStatusHistory(row) {
  return {
    id: row.id,
    vehicleId: row.vehicle_id,
    previousStatus: row.previous_status,
    newStatus: row.new_status,
    reason: row.reason,
    source: row.source,
    shiftId: row.shift_id,
    changedBy: row.changed_by_user_id ? { id: row.changed_by_user_id, fullName: row.changed_by_name || null } : null,
    createdAt: row.created_at,
  };
}

module.exports = { changeVehicleStatus, mapStatusHistory, SEVERITY };
