'use strict';

/**
 * ADM-04: monitoreo de la operacion (vista de mapa del administrador).
 *
 * Parte de la misma fuente que la consulta publica (vehicles.service.listActiveTrips)
 * y agrega datos administrativos: conductor, turno, linea, recorrido, ultima
 * ubicacion y hora, solicitudes pendientes por paradero, estado del bus e incidencias.
 *
 *  - Solo viajes `active` se muestran circulando (los finalizados desaparecen).
 *  - Ubicacion atrasada: se conserva la ultima posicion y su hora real (locationStale).
 *  - Sin senal NO significa conductor ausente ni viaje terminado: el viaje sigue listado.
 */
const { computePunctuality } = require('../martin-common/shifts.repository');
const { loadIncidents } = require('../martin-common/incidents');
const { applyOperationsUpgrade } = require('../martin-common/operations.upgrade');
const { createVehiclesService } = require('../vehicles/vehicles.service');
const { createNotificationsService } = require('../notifications/notifications.service');

function createOperationsService({ db, clock, config }) {
  applyOperationsUpgrade(db);
  const vehicles = createVehiclesService({ db, clock, config });
  const notifications = createNotificationsService({ db, clock, config });

  async function getOperations({ lineId = null } = {}) {
    const now = clock.now();
    const trips = await vehicles.listActiveTrips({ lineId, includeWithoutLocation: true });
    const items = [];
    for (const t of trips) {
      const info = await db.get(
        `SELECT s.*, u.full_name AS driver_name, p.employee_code, p.phone,
                v.plate, v.status AS vehicle_status, v.capacity,
                l.code AS line_code, l.name AS line_name, l.color_hex, l.status AS line_status,
                r.start_label, r.end_label
           FROM shifts s
           JOIN users u ON u.id = s.driver_user_id
           LEFT JOIN driver_profiles p ON p.user_id = u.id
           JOIN vehicles v ON v.id = s.vehicle_id
           JOIN routes r ON r.id = ?
           JOIN lines l ON l.id = r.line_id
          WHERE s.id = ?`,
        [t.route_id, t.shift_id],
      );
      const pending = await db.all(
        `SELECT ts.id AS trip_stop_id, ts.sequence, ts.stop_name_snapshot AS stop_name,
                ts.latitude_snapshot AS latitude, ts.longitude_snapshot AS longitude,
                SUM(CASE WHEN sr.status = 'next' THEN 1 ELSE 0 END) AS next_count, COUNT(sr.id) AS request_count
           FROM stop_requests sr JOIN trip_stops ts ON ts.id = sr.trip_stop_id
          WHERE sr.trip_id = ? AND sr.status IN ('sent','next')
          GROUP BY ts.id ORDER BY ts.sequence`,
        [t.trip_id],
      );
      const incidents = await loadIncidents(
        db,
        `WHERE i.status = 'open' AND (i.vehicle_id = ? OR (i.category = 'route' AND i.route_id = ?))`,
        [t.vehicle_id, t.route_id],
        'ORDER BY i.created_at DESC LIMIT 20',
      );
      items.push({
        tripId: t.trip_id,
        startedAt: t.started_at,
        lastPassedSequence: t.last_passed_sequence,
        vehicle: { id: t.vehicle_id, code: t.vehicle_code, plate: info.plate, status: info.vehicle_status, capacity: info.capacity },
        driver: { id: info.driver_user_id, fullName: info.driver_name, employeeCode: info.employee_code || null, phone: info.phone || null },
        shift: {
          id: info.id,
          status: info.status,
          plannedStartAt: info.planned_start_at,
          plannedEndAt: info.planned_end_at,
          actualStartAt: info.actual_start_at,
          toleranceMinutes: info.tolerance_minutes,
          punctuality: computePunctuality(info, now),
        },
        line: { id: t.line_id, code: info.line_code, name: info.line_name, colorHex: info.color_hex, status: info.line_status },
        route: { id: t.route_id, direction: t.direction, startLabel: info.start_label, endLabel: info.end_label },
        location: t.sampled_at
          ? { latitude: t.latitude, longitude: t.longitude, locationUpdatedAt: t.sampled_at, locationStale: t.location_stale }
          : { latitude: null, longitude: null, locationUpdatedAt: null, locationStale: true },
        pendingStops: pending.map((p) => ({
          tripStopId: p.trip_stop_id, sequence: p.sequence, stopName: p.stop_name,
          latitude: p.latitude, longitude: p.longitude,
          requestCount: Number(p.request_count), nextCount: Number(p.next_count),
        })),
        incidents,
      });
    }

    const counts = await db.get(
      `SELECT (SELECT COUNT(*) FROM incidents WHERE status = 'open') AS open_incidents,
              (SELECT COUNT(*) FROM vehicles WHERE status = 'out_of_service' AND enabled = 1) AS out_of_service,
              (SELECT COUNT(*) FROM shifts WHERE status = 'scheduled'
                  AND (julianday(?) - julianday(planned_start_at)) * 1440.0 > tolerance_minutes
                  AND julianday(planned_end_at) > julianday(?)) AS late_shifts`,
      [now.toISOString(), now.toISOString()],
    );
    // NTF-03: la vista de monitoreo tambien reconcilia avisos (idempotente).
    await db.transaction(() => notifications.reconcileAdmin());
    return {
      generatedAt: now.toISOString(),
      staleAfterSeconds: config.staleAfterSeconds,
      summary: {
        activeTrips: items.length,
        staleLocations: items.filter((i) => i.location.locationStale).length,
        openIncidents: Number(counts.open_incidents),
        vehiclesOutOfService: Number(counts.out_of_service),
        lateShifts: Number(counts.late_shifts),
      },
      vehicles: items,
    };
  }

  return { getOperations };
}

module.exports = { createOperationsService };
