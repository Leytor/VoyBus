'use strict';

/**
 * Motor comun de avisos dentro de la aplicacion (NTF-01, NTF-02, NTF-03).
 *
 *  - Persistencia en `notifications` (tabla de enlace del acuerdo tecnico).
 *  - Deduplicacion: `event_key` UNIQUE por evento y destinatario + INSERT OR IGNORE.
 *    Ej.: `line_suspended:4:7:user:17`, `gps_lost:12:2026-12-13T10:00:00.000Z:user:5`.
 *  - Dos formas de generar avisos, ambas idempotentes:
 *      1) en la misma transaccion de la operacion que produce el evento
 *         (incidencia nueva, cambio de turno, estado del vehiculo, avance GPS...);
 *      2) por reconciliacion al consultar la bandeja (estados que cambia el
 *         modulo de Gianny, turnos proximos o vencidos, GPS sin actualizar).
 *  - Marcar como leido solo completa `read_at`; nunca cambia turnos, vehiculos
 *    ni incidencias.
 *  - No hay push con la app cerrada: es una bandeja interna con consulta periodica.
 */
const { notFound } = require('../martin-common/http');
const { isLocationStale, localTime } = require('../martin-common/support');
const { tableExists } = require('../martin-common/operations.upgrade');
const { VEHICLE_STATUS_LABEL } = require('../martin-common/labels');

const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

function recipientSuffix(recipient) {
  return recipient.userId ? `user:${recipient.userId}` : `guest:${recipient.guestSessionId}`;
}

const shortTime = localTime;

function mapNotification(row) {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    createdAt: row.created_at,
    readAt: row.read_at,
    targetType: row.target_type,
    targetId: row.target_id,
  };
}

function createNotificationsService({ db, clock, config }) {
  const nowIso = () => clock.now().toISOString();
  const ntf = config.notifications;

  // ------------------------------------------------------------ persistencia

  /** Inserta un aviso si no existe su event_key. Devuelve true si se creo. */
  async function insert(recipient, { eventBase, type, title, body, targetType = null, targetId = null }) {
    // Preferencias del pasajero (ACC-06). Sin perfil, conservar los avisos por defecto.
    // Las alertas operativas de conductor/administrador y los invitados no se filtran.
    const category = { stop_next: 'trip', trip_finished_early: 'trip', incident: 'incidents', line_suspended: 'favorites' }[type];
    if (recipient.userId && category && await db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='account_profiles'")) {
      const profile = await db.get("SELECT p.notification_types FROM account_profiles p JOIN users u ON u.id=p.user_id WHERE p.user_id=? AND u.role='passenger'", [recipient.userId]);
      if (profile) {
        let preferences = {};
        try { preferences = JSON.parse(profile.notification_types); } catch (_) { /* Preferencias por defecto. */ }
        if (preferences?.[category] === false) return false;
      }
    }
    const eventKey = `${eventBase}:${recipientSuffix(recipient)}`;
    const result = await db.run(
      `INSERT OR IGNORE INTO notifications
         (recipient_user_id, recipient_guest_session_id, event_key, type, title, body, target_type, target_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [recipient.userId || null, recipient.userId ? null : recipient.guestSessionId, eventKey, type, title, body,
        targetType, targetId, nowIso()],
    );
    return result.changes > 0;
  }

  async function toAdmins(payload) {
    const admins = await db.all(`SELECT id FROM users WHERE role = 'admin' AND enabled = 1`);
    let created = 0;
    for (const admin of admins) if (await insert({ userId: admin.id }, payload)) created += 1;
    return created;
  }

  /** Pasajeros (registrados o invitados) con vinculo vigente a alguno de los viajes. */
  async function linkedPassengers(tripIds) {
    if (!tripIds.length) return [];
    const marks = tripIds.map(() => '?').join(',');
    const rows = await db.all(
      `SELECT DISTINCT trip_id, user_id, guest_session_id FROM trip_links
        WHERE trip_id IN (${marks}) AND ended_at IS NULL`,
      tripIds,
    );
    return rows.map((r) => ({ tripId: r.trip_id, userId: r.user_id, guestSessionId: r.guest_session_id }));
  }

  async function list(recipient, { unreadOnly = false, limit = 50 } = {}) {
    const column = recipient.userId ? 'recipient_user_id' : 'recipient_guest_session_id';
    const id = recipient.userId || recipient.guestSessionId;
    const rows = await db.all(
      `SELECT * FROM notifications WHERE ${column} = ? ${unreadOnly ? 'AND read_at IS NULL' : ''}
        ORDER BY created_at DESC, id DESC LIMIT ?`,
      [id, limit],
    );
    const unread = await db.get(
      `SELECT COUNT(*) AS n FROM notifications WHERE ${column} = ? AND read_at IS NULL`,
      [id],
    );
    return { items: rows.map(mapNotification), unreadCount: Number(unread.n) };
  }

  /** Marca leido un aviso propio. No modifica ninguna entidad de negocio. */
  async function markRead(recipient, notificationId) {
    const column = recipient.userId ? 'recipient_user_id' : 'recipient_guest_session_id';
    const id = recipient.userId || recipient.guestSessionId;
    const row = await db.get(`SELECT * FROM notifications WHERE id = ? AND ${column} = ?`, [notificationId, id]);
    // 404 tambien si es de otra persona: no se revela su existencia.
    if (!row) throw notFound('NOTIFICATION_NOT_FOUND', 'El aviso no existe.');
    if (!row.read_at) {
      await db.run('UPDATE notifications SET read_at = ? WHERE id = ? AND read_at IS NULL', [nowIso(), notificationId]);
    }
    return mapNotification(await db.get('SELECT * FROM notifications WHERE id = ?', [notificationId]));
  }

  // ------------------------------------------------------- eventos NTF-01

  /** Solicitudes en estado `next` de un viaje: "tu paradero es el siguiente". */
  async function emitStopNext(tripId) {
    const rows = await db.all(
      `SELECT sr.id, sr.trip_id, ts.stop_name_snapshot AS stop_name, tl.user_id, tl.guest_session_id
         FROM stop_requests sr
         JOIN trip_links tl ON tl.id = sr.trip_link_id
         JOIN trip_stops ts ON ts.id = sr.trip_stop_id
        WHERE sr.trip_id = ? AND sr.status = 'next'`,
      [tripId],
    );
    for (const r of rows) {
      await insert({ userId: r.user_id, guestSessionId: r.guest_session_id }, {
        eventBase: `stop_next:${r.id}`,
        type: 'stop_next',
        title: 'Tu paradero es el siguiente',
        body: `Prepárate para bajar: la próxima parada es ${r.stop_name}.`,
        targetType: 'trip',
        targetId: r.trip_id,
      });
    }
  }

  /** Solicitudes cerradas por termino del viaje: "el viaje finalizo antes de tu destino". */
  async function emitTripFinishedEarly(tripId, { sinceIso = null } = {}) {
    const rows = await db.all(
      `SELECT sr.id, sr.trip_id, ts.stop_name_snapshot AS stop_name, tl.user_id, tl.guest_session_id
         FROM stop_requests sr
         JOIN trip_links tl ON tl.id = sr.trip_link_id
         JOIN trip_stops ts ON ts.id = sr.trip_stop_id
        WHERE sr.trip_id = ? AND sr.status = 'closed' AND sr.closure_reason = 'trip_finished'
          AND (? IS NULL OR julianday(sr.closed_at) >= julianday(?))`,
      [tripId, sinceIso, sinceIso],
    );
    for (const r of rows) {
      await insert({ userId: r.user_id, guestSessionId: r.guest_session_id }, {
        eventBase: `trip_finished_early:${r.id}`,
        type: 'trip_finished_early',
        title: 'El viaje finalizó antes de tu destino',
        body: `El conductor terminó el viaje antes de llegar a ${r.stop_name}. Tu solicitud se cerró.`,
        targetType: 'trip',
        targetId: r.trip_id,
      });
    }
  }

  /** Incidencia nueva: pasajeros afectados (NTF-01), otros conductores del recorrido (NTF-02) y admins (NTF-03). */
  async function emitIncidentCreated(incident) {
    const context = await db.get(
      `SELECT v.code AS vehicle_code, u.full_name AS driver_name, l.code AS line_code, r.direction
         FROM incidents i
         JOIN users u ON u.id = i.reported_by_user_id
         LEFT JOIN vehicles v ON v.id = i.vehicle_id
         LEFT JOIN routes r ON r.id = i.route_id
         LEFT JOIN lines l ON l.id = r.line_id
        WHERE i.id = ?`,
      [incident.id],
    );
    const what = incident.category === 'route' ? 'del recorrido' : 'del vehículo';
    const where = context.line_code ? ` en la línea ${context.line_code}` : '';

    await toAdmins({
      eventBase: `incident_new:${incident.id}`,
      type: 'incident_new',
      title: `Nueva incidencia ${what}`,
      body: `${context.driver_name} (bus ${context.vehicle_code || '—'})${where}: ${incident.description}`,
      targetType: 'incident',
      targetId: incident.id,
    });

    // Pasajeros: del viaje del bus afectado y, si es del recorrido, de todos los viajes activos de ese recorrido.
    const trips = await db.all(
      `SELECT t.id FROM trips t JOIN shift_trips st ON st.id = t.shift_trip_id
        WHERE t.status = 'active' AND (t.id = ? OR (? = 'route' AND st.route_id = ?))`,
      [incident.trip_id || 0, incident.category, incident.route_id || 0],
    );
    for (const p of await linkedPassengers(trips.map((t) => t.id))) {
      await insert(p, {
        eventBase: `incident:${incident.id}`,
        type: 'incident',
        title: 'Incidencia en tu recorrido',
        body: `Se informó una incidencia ${what}${where}: ${incident.description}`,
        targetType: 'trip',
        targetId: p.tripId,
      });
    }

    if (incident.category === 'route' && incident.route_id) await emitRouteIncidentToDrivers(incident.id);
  }

  /** NTF-02: conductores (excepto quien informa) con viaje activo o turno vigente en ese recorrido. */
  async function emitRouteIncidentToDrivers(incidentId, onlyDriverId = null) {
    const incident = await db.get(
      `SELECT i.*, l.code AS line_code FROM incidents i
         JOIN routes r ON r.id = i.route_id JOIN lines l ON l.id = r.line_id WHERE i.id = ?`,
      [incidentId],
    );
    if (!incident || incident.status !== 'open') return;
    const drivers = await db.all(
      `SELECT DISTINCT s.driver_user_id AS id
         FROM shifts s JOIN shift_trips st ON st.shift_id = s.id
        WHERE st.route_id = ? AND s.status IN ('scheduled','active')
          AND julianday(s.planned_end_at) >= julianday(?)
          AND s.driver_user_id <> ? AND (? IS NULL OR s.driver_user_id = ?)`,
      [incident.route_id, nowIso(), incident.reported_by_user_id, onlyDriverId, onlyDriverId],
    );
    for (const d of drivers) {
      await insert({ userId: d.id }, {
        eventBase: `incident:${incident.id}`,
        type: 'incident',
        title: `Incidencia en el recorrido ${incident.line_code}`,
        body: incident.description,
        targetType: 'incident',
        targetId: incident.id,
      });
    }
  }

  /** NTF-01: suspension de una linea favorita. `episode` distingue suspensiones sucesivas. */
  async function emitLineSuspended(lineId, episode) {
    if (!tableExists(db, 'favorite_lines')) return 0;
    const line = await db.get('SELECT id, code, name, status FROM lines WHERE id = ?', [lineId]);
    if (!line || line.status !== 'suspended') return 0;
    const fans = await db.all(
      `SELECT f.user_id FROM favorite_lines f JOIN users u ON u.id = f.user_id
        WHERE f.line_id = ? AND u.enabled = 1`,
      [lineId],
    );
    let created = 0;
    for (const f of fans) {
      const ok = await insert({ userId: f.user_id }, {
        eventBase: `line_suspended:${lineId}:${episode}`,
        type: 'line_suspended',
        title: `Línea favorita suspendida: ${line.code}`,
        body: `La línea ${line.code} ${line.name} presenta una suspensión del servicio.`,
        targetType: 'line',
        targetId: lineId,
      });
      if (ok) created += 1;
    }
    return created;
  }

  // ------------------------------------------------------- eventos NTF-02

  /** Cambio de turno: indica que informacion se modifico. */
  async function emitShiftChanged({ shiftId, auditId, driverId, previousDriverId, changesText, cancelled }) {
    if (previousDriverId && previousDriverId !== driverId) {
      await insert({ userId: previousDriverId }, {
        eventBase: `shift_unassigned:${shiftId}:${auditId}`,
        type: 'shift_changed',
        title: 'Turno reasignado',
        body: `El turno #${shiftId} fue asignado a otro conductor y ya no aparece en tu jornada.`,
        targetType: 'shift',
        targetId: shiftId,
      });
      await insert({ userId: driverId }, {
        eventBase: `shift_assigned:${shiftId}:${auditId}`,
        type: 'shift_assigned',
        title: 'Nuevo turno asignado',
        body: `Se te asignó el turno #${shiftId}. ${changesText}`,
        targetType: 'shift',
        targetId: shiftId,
      });
      return;
    }
    await insert({ userId: driverId }, {
      eventBase: `shift_changed:${shiftId}:${auditId}`,
      type: 'shift_changed',
      title: cancelled ? 'Turno cancelado' : 'Cambio en tu turno',
      body: cancelled ? `El administrador canceló el turno #${shiftId}.` : `Turno #${shiftId}: ${changesText}`,
      targetType: 'shift',
      targetId: shiftId,
    });
  }

  /**
   * Cambio de estado de un vehiculo: conductores con turno vigente en ese bus (NTF-02)
   * y, si un conductor lo reporta fuera de servicio, administradores (NTF-03).
   */
  async function emitVehicleStatusChanged(history) {
    const vehicle = await db.get('SELECT id, code FROM vehicles WHERE id = ?', [history.vehicle_id]);
    const label = VEHICLE_STATUS_LABEL[history.new_status] || history.new_status;
    const drivers = await db.all(
      `SELECT DISTINCT driver_user_id AS id FROM shifts
        WHERE vehicle_id = ? AND status IN ('scheduled','active') AND julianday(planned_end_at) >= julianday(?)
          AND driver_user_id <> COALESCE(?, 0)`,
      [history.vehicle_id, nowIso(), history.changed_by_user_id],
    );
    for (const d of drivers) {
      await insert({ userId: d.id }, {
        eventBase: `vehicle_status:${history.id}`,
        type: 'vehicle_status',
        title: `Bus ${vehicle.code}: ${label}`,
        body: `El estado del bus asignado cambió a "${label}". Motivo: ${history.reason}`,
        targetType: 'vehicle',
        targetId: vehicle.id,
      });
    }
    if (history.new_status === 'out_of_service' && history.source !== 'admin') {
      const who = await db.get('SELECT full_name FROM users WHERE id = ?', [history.changed_by_user_id]);
      await toAdmins({
        eventBase: `vehicle_out_of_service:${history.id}`,
        type: 'vehicle_out_of_service',
        title: `Bus ${vehicle.code} fuera de servicio`,
        body: `${who ? who.full_name : 'Un conductor'} reportó el bus ${vehicle.code} fuera de servicio: ${history.reason}`,
        targetType: 'vehicle',
        targetId: vehicle.id,
      });
    }
  }

  /**
   * NTF-02: interrupcion de GPS/conexion detectada. El episodio se identifica por
   * la ultima lectura valida previa: una perdida persistente no repite avisos.
   */
  async function emitGpsLost(trip, lastSampleAt) {
    await insert({ userId: trip.driver_user_id }, {
      eventBase: `gps_lost:${trip.id}:${lastSampleAt}`,
      type: 'gps_lost',
      title: 'Se perdió la señal GPS o la conexión',
      body: `Tu ubicación no se actualiza desde las ${shortTime(lastSampleAt)}. Revisa el GPS y la red; el viaje sigue en curso.`,
      targetType: 'trip',
      targetId: trip.id,
    });
  }

  // ------------------------------------------------------ reconciliacion

  /** NTF-01: pasajero registrado o invitado. Invitados: solo avisos del viaje actual. */
  async function reconcilePassenger(recipient) {
    const column = recipient.userId ? 'user_id' : 'guest_session_id';
    const id = recipient.userId || recipient.guestSessionId;
    const since = new Date(clock.now().getTime() - 24 * HOUR_MS).toISOString();
    const links = await db.all(
      `SELECT tl.trip_id, tl.ended_at, st.route_id FROM trip_links tl
         JOIN trips t ON t.id = tl.trip_id JOIN shift_trips st ON st.id = t.shift_trip_id
        WHERE tl.${column} = ? AND (tl.ended_at IS NULL OR julianday(tl.ended_at) >= julianday(?))`,
      [id, since],
    );
    for (const link of links) {
      await emitStopNext(link.trip_id);
      await emitTripFinishedEarly(link.trip_id, { sinceIso: since });
      if (link.ended_at) continue;
      const incidents = await db.all(
        `SELECT i.id, i.category, i.description, l.code AS line_code FROM incidents i
           LEFT JOIN routes r ON r.id = i.route_id LEFT JOIN lines l ON l.id = r.line_id
          WHERE i.status = 'open' AND (i.trip_id = ? OR (i.category = 'route' AND i.route_id = ?))`,
        [link.trip_id, link.route_id],
      );
      for (const i of incidents) {
        await insert(recipient, {
          eventBase: `incident:${i.id}`,
          type: 'incident',
          title: 'Incidencia en tu recorrido',
          body: `Se informó una incidencia ${i.category === 'route' ? 'del recorrido' : 'del vehículo'}` +
            `${i.line_code ? ` en la línea ${i.line_code}` : ''}: ${i.description}`,
          targetType: 'trip',
          targetId: link.trip_id,
        });
      }
    }
    // Favoritos de lineas: solo cuentas registradas (tabla de Gianny).
    if (recipient.userId && tableExists(db, 'favorite_lines')) {
      const suspended = await db.all(
        `SELECT l.id FROM favorite_lines f JOIN lines l ON l.id = f.line_id
          WHERE f.user_id = ? AND l.status = 'suspended'`,
        [recipient.userId],
      );
      for (const line of suspended) await emitLineSuspended(line.id, await suspensionEpisode(line.id));
    }
  }

  /** Episodio de suspension: el ultimo registro de auditoria que suspendio la linea, o "initial". */
  async function suspensionEpisode(lineId) {
    const row = await db.get(
      `SELECT id FROM admin_audit_log WHERE entity_type = 'line' AND entity_id = ? AND action = 'suspended'
        ORDER BY id DESC LIMIT 1`,
      [lineId],
    );
    return row ? String(row.id) : 'initial';
  }

  /** NTF-02: proximidad de turno, GPS perdido e incidencias del recorrido para el conductor. */
  async function reconcileDriver(driverId) {
    const now = clock.now();
    const soon = new Date(now.getTime() + ntf.shiftReminderMinutes * MINUTE_MS).toISOString();
    const upcoming = await db.all(
      `SELECT s.id, s.planned_start_at, v.code AS vehicle_code FROM shifts s JOIN vehicles v ON v.id = s.vehicle_id
        WHERE s.driver_user_id = ? AND s.status = 'scheduled'
          AND julianday(s.planned_start_at) > julianday(?) AND julianday(s.planned_start_at) <= julianday(?)`,
      [driverId, now.toISOString(), soon],
    );
    for (const s of upcoming) {
      const minutes = Math.max(1, Math.round((Date.parse(s.planned_start_at) - now.getTime()) / MINUTE_MS));
      await insert({ userId: driverId }, {
        eventBase: `shift_upcoming:${s.id}:${s.planned_start_at}`,
        type: 'shift_upcoming',
        title: 'Tu turno comienza pronto',
        body: `El turno #${s.id} con el bus ${s.vehicle_code} comienza en ${minutes} min (${shortTime(s.planned_start_at)}).`,
        targetType: 'shift',
        targetId: s.id,
      });
    }

    const trips = await activeTrips('AND s.driver_user_id = ?', [driverId]);
    for (const trip of trips) {
      if (isLocationStale(trip.sampled_at || trip.started_at, now.getTime(), config.staleAfterSeconds)) {
        await emitGpsLost(trip, trip.sampled_at || trip.started_at);
      }
    }

    const openRouteIncidents = await db.all(
      `SELECT DISTINCT i.id FROM incidents i
         JOIN shift_trips st ON st.route_id = i.route_id JOIN shifts s ON s.id = st.shift_id
        WHERE i.status = 'open' AND i.category = 'route' AND s.driver_user_id = ?
          AND s.status IN ('scheduled','active') AND julianday(s.planned_end_at) >= julianday(?)`,
      [driverId, now.toISOString()],
    );
    for (const i of openRouteIncidents) await emitRouteIncidentToDrivers(i.id, driverId);
  }

  /** NTF-03: turnos no iniciados tras la tolerancia y viajes sin actualizar ubicacion. */
  async function reconcileAdmin() {
    const now = clock.now();
    const lookback = new Date(now.getTime() - ntf.adminLookbackHours * HOUR_MS).toISOString();
    const late = await db.all(
      `SELECT s.id, s.planned_start_at, s.tolerance_minutes, u.full_name AS driver_name, v.code AS vehicle_code
         FROM shifts s JOIN users u ON u.id = s.driver_user_id JOIN vehicles v ON v.id = s.vehicle_id
        WHERE s.status = 'scheduled'
          AND (julianday(?) - julianday(s.planned_start_at)) * 1440.0 > s.tolerance_minutes
          AND julianday(s.planned_start_at) >= julianday(?)`,
      [now.toISOString(), lookback],
    );
    for (const s of late) {
      await toAdmins({
        eventBase: `shift_not_started:${s.id}:${s.planned_start_at}`,
        type: 'shift_not_started',
        title: 'Turno no iniciado a tiempo',
        body: `El turno #${s.id} de ${s.driver_name} (bus ${s.vehicle_code}) debía comenzar a las ` +
          `${shortTime(s.planned_start_at)} con ${s.tolerance_minutes} min de tolerancia y aún no inicia.`,
        targetType: 'shift',
        targetId: s.id,
      });
    }

    for (const trip of await activeTrips('', [])) {
      const reference = trip.sampled_at || trip.started_at;
      if (!isLocationStale(reference, now.getTime(), config.staleAfterSeconds)) continue;
      await toAdmins({
        eventBase: `gps_stale:${trip.id}:${reference}`,
        type: 'gps_stale',
        title: `Viaje sin actualizar ubicación (bus ${trip.vehicle_code})`,
        body: `El viaje #${trip.id} de ${trip.driver_name} no informa ubicación desde las ${shortTime(reference)}. ` +
          'Es un problema de actualización (señal o conexión); no implica incumplimiento del conductor.',
        targetType: 'trip',
        targetId: trip.id,
      });
    }
  }

  async function activeTrips(extraWhere, params) {
    return db.all(
      `SELECT t.id, t.started_at, s.driver_user_id, u.full_name AS driver_name, v.code AS vehicle_code,
              (SELECT sampled_at FROM trip_locations WHERE trip_id = t.id ORDER BY sampled_at DESC, id DESC LIMIT 1)
                AS sampled_at
         FROM trips t JOIN shift_trips st ON st.id = t.shift_trip_id JOIN shifts s ON s.id = st.shift_id
         JOIN users u ON u.id = s.driver_user_id JOIN vehicles v ON v.id = s.vehicle_id
        WHERE t.status = 'active' ${extraWhere}`,
      params,
    );
  }

  return {
    insert,
    toAdmins,
    list,
    markRead,
    emitStopNext,
    emitTripFinishedEarly,
    emitIncidentCreated,
    emitLineSuspended,
    emitShiftChanged,
    emitVehicleStatusChanged,
    emitGpsLost,
    reconcilePassenger,
    reconcileDriver,
    reconcileAdmin,
    suspensionEpisode,
  };
}

module.exports = { createNotificationsService };
