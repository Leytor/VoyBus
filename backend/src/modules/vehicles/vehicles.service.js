'use strict';

const { isLocationStale } = require('../martin-common/support');

/**
 * Visualizacion de vehiculos (RED-03, antes "segundo RED-02" de la ERS).
 * Solo viajes en estado `active`; los viajes finalizados dejan de aparecer. Si no
 * llega una lectura valida en `staleAfterSeconds`, se conserva la ultima posicion
 * con locationStale = true (nunca se inventa una ubicacion nueva).
 *
 * `listActiveTrips` es la UNICA fuente de vehiculos en circulacion: la usan la
 * consulta publica y el monitoreo administrativo ADM-04 (/admin/operations).
 */
function createVehiclesService({ db, clock, config }) {
  async function listActiveTrips({ lineId = null, includeWithoutLocation = false } = {}) {
    const rows = await db.all(
      `SELECT v.id AS vehicle_id, v.code AS vehicle_code, t.id AS trip_id, t.started_at, t.last_passed_sequence,
              r.line_id, st.route_id, r.direction, s.id AS shift_id,
              loc.latitude, loc.longitude, loc.sampled_at
         FROM trips t
         JOIN shift_trips st ON st.id = t.shift_trip_id
         JOIN shifts s ON s.id = st.shift_id
         JOIN vehicles v ON v.id = s.vehicle_id
         JOIN routes r ON r.id = st.route_id
         LEFT JOIN trip_locations loc ON loc.id = (
              SELECT id FROM trip_locations
               WHERE trip_id = t.id
               ORDER BY sampled_at DESC, id DESC
               LIMIT 1)
        WHERE t.status = 'active'
          AND (? IS NULL OR r.line_id = ?)
          AND (? = 1 OR loc.id IS NOT NULL)
        ORDER BY v.code`,
      [lineId, lineId, includeWithoutLocation ? 1 : 0],
    );
    const now = clock.now().getTime();
    return rows.map((row) => ({
      ...row,
      location_stale: isLocationStale(row.sampled_at, now, config.staleAfterSeconds),
    }));
  }

  async function listActiveVehicles({ lineId = null } = {}) {
    const rows = await listActiveTrips({ lineId });
    return rows.map((row) => ({
      vehicleCode: row.vehicle_code,
      tripId: row.trip_id,
      lineId: row.line_id,
      routeId: row.route_id,
      direction: row.direction,
      latitude: row.latitude,
      longitude: row.longitude,
      locationUpdatedAt: row.sampled_at,
      locationStale: row.location_stale,
    }));
  }

  return { listActiveVehicles, listActiveTrips };
}

module.exports = { createVehiclesService };
