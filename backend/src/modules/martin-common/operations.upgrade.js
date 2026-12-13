'use strict';

/**
 * Migracion idempotente de los modulos de Martin (Entrega 3).
 *
 * Crea SOLO tablas nuevas; no modifica las 18 tablas del contrato v1.1 ni
 * `database/schema.sql`. Se puede ejecutar sobre una base vacia o ya poblada
 * (datos de noviembre) cuantas veces se quiera: todo es `IF NOT EXISTS` o
 * `INSERT OR IGNORE`.
 *
 * Tablas:
 *  - notifications (DDL exacto del acuerdo tecnico, NTF-01/02/03)
 *  - driver_profiles (ADM-02: identificador unico y contacto del conductor)
 *  - vehicle_status_history (ADM-02 / VEH-03: fecha, responsable y motivo)
 *  - shift_vehicle_conditions (VEH-03: estado de recepcion y entrega del bus)
 *  - shift_justifications (VEH-03: justificacion sin reescribir horas reales)
 *  - incidents (VEH-03 / ADM-02 / ADM-04: incidencias del bus o del recorrido)
 *  - trip_route_snapshots (ADM-01: geometria fija del viaje en curso)
 *  - admin_audit_log (ADM-01 / ADM-02 / ADM-03: historial de cambios)
 */

const STATEMENTS = [
  // --- Tabla de enlace convenida (DDL exacto del acuerdo, seccion 6).
  `CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY,
    recipient_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    recipient_guest_session_id INTEGER REFERENCES guest_sessions(id) ON DELETE CASCADE,
    event_key TEXT NOT NULL UNIQUE,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    target_type TEXT,
    target_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    read_at TEXT,
    CHECK ((recipient_user_id IS NOT NULL AND recipient_guest_session_id IS NULL) OR
           (recipient_user_id IS NULL AND recipient_guest_session_id IS NOT NULL))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_user_time ON notifications(recipient_user_id,created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_guest_time ON notifications(recipient_guest_session_id,created_at DESC)`,

  // --- ADM-02: datos del conductor que no existen en `users`.
  `CREATE TABLE IF NOT EXISTS driver_profiles (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    employee_code TEXT NOT NULL UNIQUE,
    phone TEXT,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,

  // --- ADM-02 / VEH-03: cada cambio de estado del vehiculo con fecha, responsable y motivo.
  `CREATE TABLE IF NOT EXISTS vehicle_status_history (
    id INTEGER PRIMARY KEY,
    vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
    previous_status TEXT NOT NULL,
    new_status TEXT NOT NULL CHECK (new_status IN ('operational','operational_with_notes','maintenance','out_of_service')),
    reason TEXT NOT NULL,
    changed_by_user_id INTEGER REFERENCES users(id),
    source TEXT NOT NULL CHECK (source IN ('admin','driver_handover','driver_incident')),
    shift_id INTEGER REFERENCES shifts(id),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_vehicle_status_history ON vehicle_status_history(vehicle_id, created_at DESC)`,

  // --- VEH-03: estado en que el conductor recibe (start) y entrega (end) el vehiculo.
  `CREATE TABLE IF NOT EXISTS shift_vehicle_conditions (
    id INTEGER PRIMARY KEY,
    shift_id INTEGER NOT NULL REFERENCES shifts(id),
    vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
    driver_user_id INTEGER NOT NULL REFERENCES users(id),
    phase TEXT NOT NULL CHECK (phase IN ('start','end')),
    condition TEXT NOT NULL CHECK (condition IN ('operational','operational_with_notes','out_of_service')),
    notes TEXT,
    recorded_at TEXT NOT NULL,
    UNIQUE (shift_id, phase),
    CHECK (condition = 'operational' OR (notes IS NOT NULL AND length(trim(notes)) > 0))
  )`,

  // --- VEH-03: justificaciones de atraso o termino anticipado (no reescriben horas reales).
  `CREATE TABLE IF NOT EXISTS shift_justifications (
    id INTEGER PRIMARY KEY,
    shift_id INTEGER NOT NULL REFERENCES shifts(id),
    driver_user_id INTEGER NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL CHECK (kind IN ('late_start','early_finish')),
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_shift_justifications ON shift_justifications(shift_id, created_at)`,

  // --- VEH-03 / ADM-02 / ADM-04: incidencias del vehiculo o del recorrido.
  `CREATE TABLE IF NOT EXISTS incidents (
    id INTEGER PRIMARY KEY,
    category TEXT NOT NULL CHECK (category IN ('vehicle','route')),
    description TEXT NOT NULL,
    shift_id INTEGER REFERENCES shifts(id),
    trip_id INTEGER REFERENCES trips(id),
    vehicle_id INTEGER REFERENCES vehicles(id),
    route_id INTEGER REFERENCES routes(id),
    reported_by_user_id INTEGER NOT NULL REFERENCES users(id),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
    resolution_notes TEXT,
    resolved_by_user_id INTEGER REFERENCES users(id),
    resolved_at TEXT,
    created_at TEXT NOT NULL,
    CHECK ((status = 'open' AND resolved_at IS NULL) OR (status = 'resolved' AND resolved_at IS NOT NULL))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_incidents_status_time ON incidents(status, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_incidents_vehicle ON incidents(vehicle_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_incidents_route ON incidents(route_id, status)`,

  // --- ADM-01: geometria del recorrido fijada al iniciar el viaje (trip_stops ya fija los paraderos).
  `CREATE TABLE IF NOT EXISTS trip_route_snapshots (
    trip_id INTEGER PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
    geometry_json TEXT NOT NULL CHECK (json_valid(geometry_json)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,

  // --- Historial de cambios administrativos (quien, cuando y que cambio).
  `CREATE TABLE IF NOT EXISTS admin_audit_log (
    id INTEGER PRIMARY KEY,
    entity_type TEXT NOT NULL CHECK (entity_type IN ('line','route','stop','driver','vehicle','shift','incident')),
    entity_id INTEGER NOT NULL,
    action TEXT NOT NULL,
    actor_user_id INTEGER REFERENCES users(id),
    changes_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(changes_json)),
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_admin_audit_entity ON admin_audit_log(entity_type, entity_id, created_at DESC)`,

  // --- Datos existentes: conductores previos reciben un identificador estable (no se pisa si ya existe).
  `INSERT OR IGNORE INTO driver_profiles (user_id, employee_code)
     SELECT id, 'CON-' || printf('%04d', id) FROM users WHERE role = 'driver'`,
];

const applied = new WeakSet();

/**
 * Aplica la migracion. El adaptador debe ser sincrono (node:sqlite o
 * better-sqlite3), como los que usa el servidor y las pruebas.
 */
function applyOperationsUpgrade(db) {
  if (applied.has(db)) return;
  for (const sql of STATEMENTS) {
    const result = db.run(sql, []);
    if (result && typeof result.then === 'function') {
      throw new Error('[martin] operations.upgrade requiere un adaptador SQLite síncrono.');
    }
  }
  applied.add(db);
}

/** Indica si una tabla existe (p. ej. `favorite_lines`, que crea el modulo de Gianny). */
function tableExists(db, name) {
  return Boolean(db.get(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?`, [name]));
}

module.exports = { applyOperationsUpgrade, tableExists, OPERATIONS_STATEMENTS: STATEMENTS };
