'use strict';

/** Lectura y formato de incidencias (VEH-03, ADM-02, ADM-04). */

const INCIDENT_SELECT = `
  SELECT i.*, u.full_name AS reporter_name, v.code AS vehicle_code,
         r.direction, l.id AS line_id, l.code AS line_code, l.name AS line_name,
         ru.full_name AS resolver_name
    FROM incidents i
    JOIN users u ON u.id = i.reported_by_user_id
    LEFT JOIN vehicles v ON v.id = i.vehicle_id
    LEFT JOIN routes r ON r.id = i.route_id
    LEFT JOIN lines l ON l.id = r.line_id
    LEFT JOIN users ru ON ru.id = i.resolved_by_user_id`;

function mapIncident(row) {
  return {
    id: row.id,
    category: row.category,
    description: row.description,
    status: row.status,
    shiftId: row.shift_id,
    tripId: row.trip_id,
    vehicle: row.vehicle_id ? { id: row.vehicle_id, code: row.vehicle_code } : null,
    route: row.route_id
      ? { id: row.route_id, direction: row.direction, line: { id: row.line_id, code: row.line_code, name: row.line_name } }
      : null,
    reportedBy: { id: row.reported_by_user_id, fullName: row.reporter_name },
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
    resolvedBy: row.resolved_by_user_id ? { id: row.resolved_by_user_id, fullName: row.resolver_name } : null,
    resolutionNotes: row.resolution_notes,
  };
}

async function loadIncidents(db, whereSql = '', params = [], tail = 'ORDER BY i.created_at DESC, i.id DESC LIMIT 200') {
  const rows = await db.all(`${INCIDENT_SELECT} ${whereSql} ${tail}`, params);
  return rows.map(mapIncident);
}

async function loadIncident(db, id) {
  const [incident] = await loadIncidents(db, 'WHERE i.id = ?', [id], '');
  return incident || null;
}

module.exports = { loadIncidents, loadIncident, mapIncident };
